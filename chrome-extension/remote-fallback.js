'use strict';

// 备选（隔离世界）：先登记本次打开新标签的观察范围，再执行唯一一次官网点击。
function enterRemote(getButton, signal) {
  let port;
  let marker;
  let clicked = false;
  let stopped = false;
  let timer = setTimeout(prepare, REMOTE.clickDelayMs);

  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    if (marker && window.__kuniaoRemoteAttempt === marker) delete window.__kuniaoRemoteAttempt;
    port?.disconnect();
    window.removeEventListener('click', manualAction, true);
    window.removeEventListener('auxclick', manualAction, true);
    signal.removeEventListener('abort', stop);
  }

  function manualAction(event) {
    if (event.isTrusted) stop();
  }

  function clickOnce(attempt) {
    if (stopped || clicked || signal.aborted) return;
    clicked = true;
    clearTimeout(timer);
    const button = getButton();
    if (!button) return stop();

    // 仅存在于扩展隔离世界；不写入页面 DOM、URL 或持久存储。
    if (attempt) {
      marker = attempt;
      window.__kuniaoRemoteAttempt = attempt;
    }
    button.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const request = new Event('kuniao-vps:enter-remote', { bubbles: true, cancelable: true });
    // 主世界未加载或无法接管 window.open 时直接使用原生点击。
    if (button.dispatchEvent(request)) button.click();
  }

  function prepare() {
    timer = setTimeout(clickOnce, REMOTE.readyTimeoutMs);
    try {
      port = chrome.runtime.connect({ name: REMOTE_PORT });
      port.onMessage.addListener(clickOnce);
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        clickOnce(); // 后台不可用也不影响首选路径
        stop();
      });
    } catch {
      clickOnce();
      stop();
    }
  }

  signal.addEventListener('abort', stop, { once: true });
  window.addEventListener('click', manualAction, true);
  window.addEventListener('auxclick', manualAction, true);
}
