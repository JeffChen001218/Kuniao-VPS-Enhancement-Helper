'use strict';

(() => {
  const PANEL_ID = 'tm-vps-auto-login-root';
  const EXTERNAL_JUMP_BUTTON_CLASS = 'tm-vps-saved-link-jump';
  const observedPasswordInputs = new WeakSet();
  let mappingsCache = [];
  let originalDocumentTitle = document.title;
  let appliedMappingTitle = '';
  let lastSubmit;
  let remoteAttempt;
  let refreshTimer;

  function isExternalSavedLinkHost() {
    return EXTERNAL_LINK_HOSTS.includes(location.hostname);
  }

  if (!isVpsHost() && !isExternalSavedLinkHost()) return;

  function readMappings() {
    return mappingsCache.slice();
  }

  async function writeMappings(mappings) {
    mappingsCache = normalizeMappings(mappings);
    await storageSet({
      [STORAGE_KEY]: mappingsCache,
    });
    refreshPage();
  }

  async function loadMappings() {
    const result = await storageGet({
      [STORAGE_KEY]: [],
    });
    mappingsCache = normalizeMappings(result[STORAGE_KEY]);
  }

  function findMappingForCurrentPage(mappings = readMappings()) {
    const currentKey = getMappingMatchKey(location.href);
    return mappings.find((item) => getMappingMatchKey(item.url) === currentKey) || null;
  }

  function extractProjectNumber(value) {
    return String(value || '').match(PROJECT_NUMBER_PATTERN)?.[0] || '';
  }

  function syncDocumentTitle(matched) {
    const matchedNumber = String(matched?.number || '').trim();

    if (!matchedNumber) {
      if (!appliedMappingTitle && document.title) {
        originalDocumentTitle = document.title;
      } else if (appliedMappingTitle && document.title !== appliedMappingTitle) {
        originalDocumentTitle = document.title;
      } else if (appliedMappingTitle && document.title === appliedMappingTitle) {
        document.title = originalDocumentTitle;
      }

      appliedMappingTitle = '';
      return;
    }

    if (!appliedMappingTitle && document.title) {
      originalDocumentTitle = document.title;
    }

    appliedMappingTitle = matchedNumber;
    if (document.title !== matchedNumber) {
      document.title = matchedNumber;
    }
  }

  function getPendingPasswordStorageKey(url) {
    return `tm-vps-auto-login:pending-password:${url}`;
  }

  function setPendingPassword(url, password) {
    if (!url) {
      return;
    }

    const storageKey = getPendingPasswordStorageKey(url);
    if (!password) {
      sessionStorage.removeItem(storageKey);
      return;
    }

    sessionStorage.setItem(storageKey, password);
  }

  function getPendingPassword(url) {
    if (!url) {
      return '';
    }

    return sessionStorage.getItem(getPendingPasswordStorageKey(url)) || '';
  }

  function clearPendingPassword(url) {
    if (!url) {
      return;
    }

    sessionStorage.removeItem(getPendingPasswordStorageKey(url));
  }

  // 进入按钮出现即视为登录成功；保留原来的编号、稳定地址和导入格式。
  async function saveLogin(url, matched) {
    const password = getPendingPassword(url);
    const successUrl = normalizeSuccessUrl(location.href);
    const mappings = readMappings();
    if (password) {
      const previous = mappings.find(item => item.url === url);
      const entry = {
        id: previous?.id || createMappingId(),
        number: previous?.number || '',
        url,
        successUrl: successUrl || previous?.successUrl || '',
        password,
      };
      await writeMappings([entry, ...mappings.filter(item => item.url !== url)]);
      if (getPendingPassword(url) === password) clearPendingPassword(url);
    } else if (matched && successUrl && matched.successUrl !== successUrl) {
      await writeMappings(mappings.map(item => item.id === matched.id ? { ...item, successUrl } : item));
    }
  }

  function dispatchInputEvents(input) {
    if (hasEnteredRemoteSession()) {
      return;
    }

    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function fillInputValue(input, value) {
    if (hasEnteredRemoteSession()) {
      return;
    }

    const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value');
    if (descriptor && typeof descriptor.set === 'function') {
      descriptor.set.call(input, value);
    } else {
      input.value = value;
    }
    dispatchInputEvents(input);
  }

  function findLoginPasswordInput() {
    if (hasEnteredRemoteSession()) {
      return null;
    }

    for (const selector of PASSWORD_SELECTORS) {
      for (const input of document.querySelectorAll(selector)) {
        if (isVisible(input)) return input;
      }
    }

    return null;
  }

  function observeManualPasswordInput(input) {
    if (hasEnteredRemoteSession() ||
      !(input instanceof HTMLInputElement) ||
      observedPasswordInputs.has(input)) {
      return;
    }

    observedPasswordInputs.add(input);

    const savePassword = (event) => {
      if (!event.isTrusted || hasEnteredRemoteSession()) {
        return;
      }

      setPendingPassword(normalizeUrl(location.href), input.value.trim());
    };

    input.addEventListener('input', savePassword);
    input.addEventListener('change', savePassword);
  }

  function isVisible(element) {
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      rect.width > 0 &&
      rect.height > 0;
  }

  function clickLoginButton(input) {
    if (hasEnteredRemoteSession()) {
      return false;
    }

    const form = input.form;
    const candidates = [];
    const scope = form || document;

    for (const selector of LOGIN_SELECTORS) {
      candidates.push(...scope.querySelectorAll(selector));
    }

    const found = candidates.find((button) => {
      if (!isVisible(button) || button.matches(':disabled, [aria-disabled=true]') || isRemoteButton(button)) {
        return false;
      }

      const text = `${button.innerText || ''} ${button.getAttribute('value') || ''}`.toLowerCase();
      return LOGIN_KEYWORDS.some((keyword) => text.includes(keyword));
    });

    if (found) {
      if (found.type === 'submit' && found.form?.requestSubmit) {
        found.form.requestSubmit(found);
      } else {
        found.click(); // type=button 不是合法的 requestSubmit 参数
      }
      return true;
    }

    if (form && typeof form.requestSubmit === 'function') {
      form.requestSubmit();
      return true;
    }

    if (form) {
      form.submit();
      return true;
    }

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }));
    return false;
  }

  function isRemoteButton(button) {
    return button.textContent.replace(/\s+/g, '').includes(REMOTE.buttonText);
  }

  function findEnterRemoteButton() {
    return [...document.querySelectorAll('button:not(:disabled):not([aria-disabled=true])')]
      .find(button => isRemoteButton(button) && isVisible(button));
  }

  function hasEnteredRemoteSession() {
    return Boolean(document.querySelector(REMOTE.sessionSelector));
  }

  function cancelRemoteAttempt() {
    remoteAttempt?.controller.abort();
    remoteAttempt = null;
  }

  // 同一次登录只允许一次自动进入。登录框再次出现、已连接或页面改变时撤销旧任务。
  async function tryAutoLogin(matched) {
    const url = normalizeUrl(location.href);
    if (remoteAttempt && remoteAttempt.page !== location.href) cancelRemoteAttempt();

    if (hasEnteredRemoteSession()) {
      cancelRemoteAttempt();
      lastSubmit = null;
      return;
    }

    const input = findLoginPasswordInput();
    if (input) {
      cancelRemoteAttempt();
      observeManualPasswordInput(input);
      if (!matched || (lastSubmit?.url === url && Date.now() - lastSubmit.at < SUBMIT_GUARD_MS)) return;
      lastSubmit = { url, at: Date.now() };
      fillInputValue(input, matched.password);
      clickLoginButton(input);
      return;
    }

    if (remoteAttempt || !findEnterRemoteButton()) return;
    lastSubmit = null;
    const controller = new AbortController();
    const { signal } = controller;
    const page = location.href;
    remoteAttempt = { page, controller }; // 写存储也会触发刷新，先锁定这一轮。
    try {
      await saveLogin(url, matched);
    } catch {
      console.warn('[VPS Extension] 保存映射失败，继续尝试进入远程。');
    }
    if (signal.aborted) return;

    enterRemote(() => {
      const button = page === location.href && !hasEnteredRemoteSession() &&
        !findLoginPasswordInput() && findEnterRemoteButton();
      if (!button && !signal.aborted) cancelRemoteAttempt();
      return button;
    }, signal);
  }

  function isExactClassSpan(element, className) {
    return element instanceof HTMLSpanElement &&
      String(element.getAttribute('class') || '').trim() === className;
  }

  function getExactClassSpans(className, root = document) {
    return Array.from(root.querySelectorAll(`span.${className}`))
      .filter((element) => isExactClassSpan(element, className));
  }

  function getNumberedMappings(mappings = readMappings()) {
    return mappings
      .map((item) => ({
        ...item,
        number: String(item.number || '').trim(),
        normalizedNumber: String(item.number || '').replace(/\s+/g, ''),
      }))
      .filter((item) => item.number && item.normalizedNumber && item.url)
      .sort((a, b) => b.normalizedNumber.length - a.normalizedNumber.length);
  }

  function findMappingForExternalLabel(label, numberedMappings) {
    const labelText = String(label.textContent || '');
    const normalizedLabelText = labelText.replace(/\s+/g, '');
    return numberedMappings.find((item) => (
      labelText.includes(item.number) ||
      normalizedLabelText.includes(item.normalizedNumber)
    )) || null;
  }

  function syncExternalProjectTitle() {
    if (!isExternalSavedLinkHost()) {
      return;
    }

    const projectNumber = getExactClassSpans(RENDER_LABEL_CLASS)
      .map((label) => extractProjectNumber(label.textContent))
      .find(Boolean);
    if (projectNumber && document.title !== projectNumber) {
      document.title = projectNumber;
    }
  }

  function getExternalMatchedMappings(mappings = readMappings()) {
    if (!isExternalSavedLinkHost()) {
      return [];
    }

    const numberedMappings = getNumberedMappings(mappings);
    if (numberedMappings.length === 0) {
      return [];
    }

    const matchedIds = new Set();
    getExactClassSpans(RENDER_LABEL_CLASS).forEach((label) => {
      const mapping = findMappingForExternalLabel(label, numberedMappings);
      if (mapping?.id) {
        matchedIds.add(mapping.id);
      }
    });

    return numberedMappings.filter((item) => matchedIds.has(item.id));
  }

  function getCurrentPageState(mappings) {
    const vps = isVpsHost();
    const matched = vps ? findMappingForCurrentPage(mappings) : null;
    const associated = vps ? [matched].filter(Boolean) : getExternalMatchedMappings(mappings);
    return {
      ok: true,
      pageType: vps ? 'vps' : 'external',
      currentUrl: location.href,
      normalizedUrl: normalizeUrl(location.href),
      matchedMappingId: matched?.id || '',
      associatedMappingIds: associated.map(item => item.id),
    };
  }

  function removeInPagePanel() {
    document.getElementById(PANEL_ID)?.remove();
  }

  function removeExternalSavedLinkButtons() {
    document.querySelectorAll(`.${EXTERNAL_JUMP_BUTTON_CLASS}`).forEach((button) => {
      button.remove();
    });
  }

  function refreshPage() {
    if (isVpsHost()) {
      const matched = findMappingForCurrentPage();
      syncDocumentTitle(matched);
      tryAutoLogin(matched);
    } else {
      syncExternalProjectTitle();
      removeExternalSavedLinkButtons();
    }
  }

  function queueRefresh() {
    if (refreshTimer) return;
    refreshTimer = window.setTimeout(() => {
      refreshTimer = 0;
      refreshPage();
    }, REFRESH_DELAY_MS);
  }

  async function boot() {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || !changes[STORAGE_KEY]) {
        return;
      }

      mappingsCache = normalizeMappings(changes[STORAGE_KEY].newValue);
      refreshPage();
    });

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || message.target !== CONTENT_TARGET) {
        return false;
      }

      if (message.type === 'confirm-remote' && isVpsHost()) {
        try {
          const attempt = window.opener?.__kuniaoRemoteAttempt;
          sendResponse(attempt ? { attempt, url: location.href, connected: hasEnteredRemoteSession() } : null);
        } catch {
          sendResponse(null); // 没有可验证的同源 opener
        }
        return false;
      }

      if (message.type === 'get-page-state') {
        storageGet({
          [STORAGE_KEY]: [],
        }).then((result) => {
          const latestMappings = normalizeMappings(result[STORAGE_KEY]);
          sendResponse(getCurrentPageState(latestMappings));
        });
        return true;
      }

      sendResponse({
        ok: false,
        error: `unknown-message:${message.type || ''}`,
      });
      return false;
    });

    await loadMappings();
    removeInPagePanel();
    // 先观察再提交，避免同步替换登录框时错过第一次进入机会。
    const observer = new MutationObserver(records => {
      // 远程画面频繁改变样式，无需因此反复扫描登录表单。
      if (!remoteAttempt && !lastSubmit && records.every(record => record.type === 'attributes') &&
        hasEnteredRemoteSession()) return;
      queueRefresh();
    });
    const options = { childList: true, subtree: true };
    if (isVpsHost()) {
      options.attributeFilter = ['disabled', 'aria-disabled', 'hidden', 'class', 'style'];
      window.addEventListener('pagehide', cancelRemoteAttempt);
      window.addEventListener('pageshow', queueRefresh);
    }
    observer.observe(document.documentElement, options);
    refreshPage();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
