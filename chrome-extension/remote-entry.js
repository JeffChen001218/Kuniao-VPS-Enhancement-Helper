'use strict';

// 首选（MAIN）：只在自动点击的同步调用栈内接收地址，不向页面暴露扩展存储。
(() => {
  const entryEvent = 'kuniao-vps:enter-remote';
  const timestampKey = /^remote[\s_-]*time[\s_-]*stamp$/i;

  function classify(raw) {
    if (!raw || raw === 'about:blank') return 'native';
    let url;
    try {
      url = new URL(raw, document.baseURI);
    } catch {
      return 'invalid';
    }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.href === location.href) {
      return 'invalid';
    }

    const timestamp = [...url.searchParams].some(([key, value]) => timestampKey.test(key) && value);
    return timestamp && url.origin === location.origin && url.pathname === location.pathname
      ? url.href
      : 'native';
  }

  document.addEventListener(entryEvent, event => {
    const button = event.target;
    if (!(button instanceof HTMLButtonElement) || !event.cancelable || button.disabled) return;

    const originalOpen = window.open;
    let destination;
    function capture(...args) {
      if (destination) return null;
      const result = classify(args[0]);
      // 非首选格式或先开空窗再赋地址：同一次点击交回官网，不重复触发业务请求。
      if (result === 'native') return originalOpen.apply(window, args);
      if (result !== 'invalid') destination = result;
      return null;
    }

    try {
      window.open = capture;
      if (window.open !== capture) return;
      event.preventDefault(); // 回执：点击已由主世界执行
      button.click();
    } finally {
      if (window.open === capture) window.open = originalOpen;
    }
    if (destination) location.replace(destination);
  });
})();
