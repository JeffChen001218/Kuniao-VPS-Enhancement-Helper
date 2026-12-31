'use strict';

importScripts('config.js');

// 并行开页时 openerTabId 可能指向当时的前台标签。用一次性标记校验实际 opener。
function matchesRemote(tab, source) {
  if (tab.status !== 'complete' || tab.pendingUrl) return false;
  try {
    const next = new URL(tab.url);
    const from = new URL(source.url);
    return next.origin === from.origin && next.pathname === from.pathname &&
      !next.username && !next.password &&
      ['type', 'key'].every(key => next.searchParams.get(key) === from.searchParams.get(key));
  } catch {
    return false;
  }
}

chrome.runtime.onConnect.addListener(port => {
  const { tab: source, frameId, url } = port.sender;
  if (port.name !== REMOTE_PORT || frameId !== 0 || !source?.id ||
    !url || !VPS_HOSTS.includes(new URL(url).hostname) || source.url !== url) {
    port.disconnect();
    return;
  }

  const attempt = crypto.randomUUID();
  const createdIds = new Set();
  const candidates = new Set();
  let active = true;
  let confirmTimer;
  const deadline = Date.now() + REMOTE.watchTimeoutMs;
  const expiry = setTimeout(stop, REMOTE.watchTimeoutMs);

  function stop() {
    if (!active) return;
    active = false;
    clearTimeout(expiry);
    clearTimeout(confirmTimer);
    chrome.tabs.onCreated.removeListener(created);
    chrome.tabs.onUpdated.removeListener(updated);
    port.disconnect();
  }

  async function verifyChild(id) {
    try {
      // 网络错误页也可能上报 complete；要求实际加载的子页确认来源及地址。
      const reply = await chrome.tabs.sendMessage(id, {
        target: CONTENT_TARGET, type: 'confirm-remote',
      }, { frameId: 0 });
      if (reply?.attempt !== attempt) return null;
      return { id, url: reply.url, connected: reply.connected };
    } catch {
      return null;
    }
  }

  function scheduleConfirm() {
    clearTimeout(confirmTimer);
    confirmTimer = setTimeout(confirm, REMOTE.confirmDelayMs);
  }

  async function confirm() {
    const verified = (await Promise.all([...candidates].map(verifyChild))).filter(Boolean);
    if (!active || !verified.length) return;
    if (verified.length !== 1) return stop();
    const [match] = verified;
    // 单页应用的远程界面可能晚于标签加载完成。只复核，不再次点击。
    if (!match.connected) return scheduleConfirm();
    try {
      const [original, child] = await Promise.all([chrome.tabs.get(source.id), chrome.tabs.get(match.id)]);
      if (!active || Date.now() >= deadline || original.url !== url || original.pendingUrl ||
        child.url !== match.url || !matchesRemote(child, source)) return;
      stop();
      await chrome.tabs.remove(source.id);
    } catch {
      stop(); // 任一标签已关闭，不再重试
    }
  }

  function created(tab) {
    createdIds.add(tab.id);
    updated(tab.id, tab, tab);
  }

  function updated(id, change, tab) {
    if (id === source.id && (change.status === 'loading' || change.url)) return stop();
    if (!createdIds.has(id) || !(change.status || change.url)) return;
    candidates.delete(id);
    if (!matchesRemote(tab, source)) return;
    candidates.add(id);
    scheduleConfirm();
  }

  port.onDisconnect.addListener(stop);
  chrome.tabs.onCreated.addListener(created);
  chrome.tabs.onUpdated.addListener(updated);
  port.postMessage(attempt);
});
