'use strict';

// 常用设置。增删站点时同步调整 manifest.json 的匹配范围，以下时间单位均为毫秒。
const VPS_HOSTS = ['home.kuniaovps.com', 'home.geliyun.com'];
const EXTERNAL_LINK_HOSTS = ['ntba.gte666.com'];
const REMOTE = Object.freeze({
  buttonText: '进入远程',
  sessionSelector: 'div[class^="headerStatusBar_"], div[class*=" headerStatusBar_"]',
  clickDelayMs: 500,
  watchTimeoutMs: 8000,   // 超时只停止观察，不关原页
  readyTimeoutMs: 1000,   // 后台无响应时仍允许首选方案工作
  confirmDelayMs: 250,    // 新标签加载完成后复核
});
const SUBMIT_GUARD_MS = 60000;
const REFRESH_DELAY_MS = 150;
const RENDER_LABEL_CLASS = 'render-label';
const PROJECT_NUMBER_PATTERN = /\d{3}[A-Z]/;

// 登录页适配，优先匹配靠前的选择器。
const PASSWORD_SELECTORS = [
  'input[type="password"]', 'input[autocomplete="current-password"]',
  'input[name*="pass" i]', 'input[id*="pass" i]',
  'input[placeholder*="密码"]', 'input[placeholder*="password" i]',
];
const LOGIN_SELECTORS = [
  'button[type="submit"]', 'input[type="submit"]', 'button:not([type])', 'button[type="button"]',
];
const LOGIN_KEYWORDS = [
  'login', 'log in', 'submit', 'connect', 'unlock', 'signin', 'sign in',
  '登录', '进入', '连接', '提交', '确认',
];

const STORAGE_KEY = 'vps-auto-login-mappings';
const CONTENT_TARGET = 'kuniao-vps-content';
const REMOTE_PORT = 'kuniao-vps:remote-attempt';
