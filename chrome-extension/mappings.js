'use strict';

// 映射使用稳定的匹配键，实际远程跳转不经此处，避免丢失签名、时间戳或片段。
// 内容脚本仍允许相对于站点的地址；弹窗中的地址必须为绝对路径。
const mappingBase = location.protocol === 'chrome-extension:' ? undefined : location.origin;

function normalizeHostName(host) {
  return String(host || '').split(':')[0];
}

function isVpsHost(host = location.host) {
  return VPS_HOSTS.includes(normalizeHostName(host));
}

function isRemoteTimestampParam(key) {
  return /remote\s*timestamp/i.test(String(key || '').replace(/[_-]/g, ''));
}

function isIpAddressParam(key) {
  return /^ipaddress$/i.test(String(key || '').replace(/[_-]/g, ''));
}

function getSearchParamEntry(url, matcher) {
  const key = Array.from(url.searchParams.keys()).find((candidate) => matcher(candidate));
  return {
    key: key || '',
    value: key ? String(url.searchParams.get(key) || '') : '',
  };
}

function buildNormalizedUrl(input, { preserveConnectionParams = false } = {}) {
  const raw = String(input || '').trim();
  if (!raw) {
    return '';
  }

  try {
    const url = new URL(raw, mappingBase);
    const typeEntry = getSearchParamEntry(url, (key) => String(key || '').toLowerCase() === 'type');
    const keyEntry = getSearchParamEntry(url, (key) => String(key || '').toLowerCase() === 'key');
    const ipAddressEntry = getSearchParamEntry(url, isIpAddressParam);
    const remoteTimestampEntry = getSearchParamEntry(url, isRemoteTimestampParam);

    if (isVpsHost(url.host)) {
      url.protocol = 'https:';
    }

    url.pathname = url.pathname.replace(/\/{2,}/g, '/');
    if (url.pathname.length > 1) {
      url.pathname = url.pathname.replace(/\/+$/, '');
    }

    url.hash = '';
    url.search = '';
    if (typeEntry.key) {
      url.searchParams.set(typeEntry.key, typeEntry.value);
    }
    if (keyEntry.key) {
      url.searchParams.set(keyEntry.key, keyEntry.value);
    }

    if (preserveConnectionParams) {
      if (ipAddressEntry.value) {
        url.searchParams.set(ipAddressEntry.key || 'ipAddress', ipAddressEntry.value);
      }
      if (remoteTimestampEntry.value) {
        url.searchParams.set(remoteTimestampEntry.key || 'remoteTimeStamp', remoteTimestampEntry.value);
      }
    }

    return url.toString();
  } catch (error) {
    return raw;
  }
}

function normalizeUrl(input) {
  return buildNormalizedUrl(input);
}

function normalizeSuccessUrl(input) {
  const normalized = buildNormalizedUrl(input, {
    preserveConnectionParams: true,
  });
  if (!normalized) {
    return '';
  }

  try {
    const url = new URL(normalized, mappingBase);
    const ipAddressEntry = getSearchParamEntry(url, isIpAddressParam);
    const remoteTimestampEntry = getSearchParamEntry(url, isRemoteTimestampParam);
    return ipAddressEntry.value || remoteTimestampEntry.value ? url.toString() : '';
  } catch (error) {
    return '';
  }
}

function getMappingMatchKey(input) {
  try {
    const url = new URL(normalizeUrl(input), mappingBase);
    if (isVpsHost(url.host)) {
      url.host = 'supported-vps-host.invalid';
    }

    return url.toString();
  } catch (error) {
    return normalizeUrl(input);
  }
}

function createMappingId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeMappings(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  const seenUrls = new Set();
  return value
    .map((item) => {
      const normalizedUrl = normalizeUrl(item?.url || '');
      const normalizedSuccessUrl = normalizeSuccessUrl(item?.successUrl || '');
      return {
        id: String(item?.id || createMappingId()),
        number: item?.number == null ? '' : String(item.number),
        url: normalizedUrl,
        successUrl: normalizedSuccessUrl &&
          getMappingMatchKey(normalizedSuccessUrl) === getMappingMatchKey(normalizedUrl)
          ? normalizedSuccessUrl
          : '',
        password: String(item?.password || ''),
      };
    })
    .filter((item) => {
      if (!item.url || !item.password || seenUrls.has(item.url)) {
        return false;
      }

      seenUrls.add(item.url);
      return true;
    });
}

function storageGet(defaults) {
  return new Promise((resolve) => {
    chrome.storage.local.get(defaults, (result) => {
      const error = chrome.runtime.lastError;
      if (error) {
        console.warn('[VPS Extension] chrome.storage.local.get failed.', error);
        resolve(defaults);
        return;
      }

      resolve(result || defaults);
    });
  });
}

function storageSet(values) {
  return new Promise((resolve) => {
    chrome.storage.local.set(values, () => {
      const error = chrome.runtime.lastError;
      if (error) {
        console.warn('[VPS Extension] chrome.storage.local.set failed.', error);
      }
      resolve(!error);
    });
  });
}
