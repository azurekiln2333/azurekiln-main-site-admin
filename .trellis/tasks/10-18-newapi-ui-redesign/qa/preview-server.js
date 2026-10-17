#!/usr/bin/env node
/**
 * AzureKiln Admin —— 本地预览 / QA 假后端
 *
 * 目的：在没有 MySQL 与 SSO 的机器上，单独预览并验收 public/admin.html。
 * 只做三件事：
 *   1. 静态托管 public/（与 Express 的 express.static 行为对齐：/ -> admin.html）
 *   2. 用 config/default-content.js 的默认数据模拟四个真实接口
 *   3. 通过 URL / 环境变量注入故障，覆盖 admin.html 里所有 gate 分支
 *
 * 不依赖任何 npm 包（只用 Node 内置模块），Node >= 18。
 * 不修改 public/ 与后端任何文件；内存态数据只存在于本进程。
 *
 * 用法：
 *   node .trellis/tasks/10-18-newapi-ui-redesign/qa/preview-server.js
 *   -> http://127.0.0.1:4173/?mock=admin
 *
 * 详见同目录 README.md。
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const PUBLIC_DIR = path.join(REPO_ROOT, 'public');
const DEFAULT_CONTENT = require(path.join(REPO_ROOT, 'config', 'default-content.js'));

const HOST = process.env.QA_HOST || '127.0.0.1';
const PORT = Number(process.env.QA_PORT || 4173);

/** 这些状态码用于 /api/admin/me，直接驱动 admin.html 的 gate 分支 */
const ME_SCENARIOS = new Set(['admin', 'nonadmin', 'unauth', 'sso', 'error']);
/** 这些用于 /api/admin/content/:key，验证保存失败提示 */
const SAVE_SCENARIOS = new Set(['save400', 'save403', 'save500', 'save502', 'slow']);

const ADMIN_USER = {
  id: 1,
  username: 'lichengyu',
  email: 'lichengyu@azurekiln.cn',
  name: '天青窑',
  avatar: '',
  role: 'admin',
  isAdmin: true
};

const PLAIN_USER = {
  id: 2,
  username: 'guest',
  email: 'guest@azurekiln.cn',
  name: '普通用户',
  avatar: '',
  role: 'user',
  isAdmin: false
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8'
};

const SECTION_KEYS = Object.keys(DEFAULT_CONTENT);

/** 深拷贝：避免 mock 保存把 require 缓存里的默认值改掉 */
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/** 会话态内容（进程内），初始值来自 config/default-content.js */
const store = {
  sections: clone(DEFAULT_CONTENT),
  /** key -> { at: ISO, value }，仅用于 /__qa/state 与日志 */
  saved: {},
  log: []
};

/**
 * 解析本次请求的场景。
 * 优先级：query > 环境变量 > 默认。
 * query 用 `?mock=`，另外兼容 `?me=`（gate 场景）与 `?save=`（保存失败场景），
 * 这样前端页面自己的 `?error=` 参数不会和 harness 打架。
 */
function resolveScenario(url) {
  const env = process.env.QA_SCENARIO || 'admin';
  const mock = url.searchParams.get('mock');
  const me = url.searchParams.get('me') || mock || env;
  const save = url.searchParams.get('save') || mock || env;
  return {
    me: ME_SCENARIOS.has(me) ? me : 'admin',
    save: SAVE_SCENARIOS.has(save) ? save : 'ok'
  };
}

function recordLog(entry) {
  store.log.push(entry);
  if (store.log.length > 200) store.log.shift();
  const payload = entry.body === undefined ? '' : ' ' + JSON.stringify(entry.body).slice(0, 400);
  console.log(`[qa] ${entry.at} ${entry.status} ${entry.method} ${entry.path}${payload}`);
}

function sendJson(req, res, status, body, extraHeaders) {
  const text = JSON.stringify(body);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(text)
  }, extraHeaders || {}));
  res.end(text);
  recordLog({
    at: new Date().toISOString(),
    method: req.method,
    path: req.url,
    status,
    body: body
  });
}

function sendText(req, res, status, text, contentType) {
  res.writeHead(status, {
    'Content-Type': contentType || 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(text)
  });
  res.end(text);
  recordLog({ at: new Date().toISOString(), method: req.method, path: req.url, status });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 512 * 1024) {
        reject(new Error('body_too_large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve(null);
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(new Error('invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

function isSectionValid(key, value) {
  if (!Array.isArray(value)) return '必须是非空数组';
  if (key === 'about_paragraphs') {
    if (value.length === 0) return '必须是非空数组';
    return value.every((p) => typeof p === 'string' && p.trim()) ? null : '段落必须是非空字符串';
  }
  if (value.length === 0) return '必须是非空数组';
  return value.every((item) => item && typeof item === 'object' && !Array.isArray(item)) ? null : '条目必须是对象';
}

/** 静态文件：与 express.static(path.join(__dirname, 'public')) + '/'->admin.html 对齐 */
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/admin.html';
  const filePath = path.join(PUBLIC_DIR, path.normalize(rel));
  // 目录穿越防护
  if (!filePath.startsWith(PUBLIC_DIR)) {
    return sendText(req, res, 403, 'Forbidden');
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      return sendText(req, res, 404, 'Not Found\n（harness 只托管 public/ 下的静态文件）');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    fs.createReadStream(filePath).pipe(res);
    recordLog({ at: new Date().toISOString(), method: req.method, path: req.url, status: 200 });
  });
}

/**
 * GET /api/admin/me —— 复刻 services/sso.js requireAdmin 的三种拒绝方式：
 *   401 未登录 / 403 非管理员（带 error_description）/ 502 SSO 不可用
 */
function handleMe(req, res, scenario) {
  switch (scenario.me) {
    case 'nonadmin':
      return sendJson(req, res, 403, {
        error: 'forbidden',
        error_description: '当前账号缺少 admin 角色，请使用管理员账号登录后重试。'
      });
    case 'unauth':
      // 不带 attempts 时 admin.html 会 302 到 /oauth/login；harness 用 401 让守卫逻辑自己走
      return sendJson(req, res, 401, { error: 'unauthorized', error_description: '未登录' });
    case 'sso':
      return sendJson(req, res, 502, {
        error: 'sso_unavailable',
        error_description: '无法连接 AzureKiln SSO 校验登录态。'
      });
    case 'error':
      return sendJson(req, res, 500, { error: 'internal_error', error_description: '服务器内部错误' });
    case 'admin':
    default:
      return sendJson(req, res, 200, { user: ADMIN_USER });
  }
}

/** POST /api/admin/logout —— 真实实现是 destroy session 后 { ok: true } */
function handleLogout(req, res) {
  sendJson(req, res, 200, { ok: true });
}

function handleContent(req, res) {
  sendJson(req, res, 200, { sections: store.sections });
}

async function handleSave(req, res, key, scenario) {
  if (scenario.save === 'slow') {
    await new Promise((resolve) => setTimeout(resolve, 2500));
  }
  if (scenario.save === 'save403') {
    return sendJson(req, res, 403, { error: 'forbidden', error_description: '没有管理员权限，无法保存。' });
  }
  if (scenario.save === 'save500') {
    return sendJson(req, res, 500, { error: 'internal_error', error_description: '服务器内部错误' });
  }
  if (scenario.save === 'save502') {
    return sendJson(req, res, 502, { error: 'sso_unavailable', error_description: '无法连接 AzureKiln SSO 校验登录态。' });
  }
  if (!SECTION_KEYS.includes(key)) {
    return sendJson(req, res, 404, { error: 'not_found', error_description: '未知的 section' });
  }
  let body;
  try {
    body = await readBody(req);
  } catch (error) {
    return sendJson(req, res, 400, { error: 'invalid_content', error_description: '请求体不是合法 JSON' });
  }
  if (scenario.save === 'save400') {
    return sendJson(req, res, 400, { error: 'invalid_content', error_description: '（harness 注入）缺少必填字符串字段' });
  }
  const value = body && body.value;
  const invalid = isSectionValid(key, value);
  if (invalid) {
    return sendJson(req, res, 400, { error: 'invalid_content', error_description: invalid });
  }
  store.sections[key] = clone(value);
  store.saved[key] = { at: new Date().toISOString(), value: clone(value) };
  sendJson(req, res, 200, { ok: true, section: key });
}

/** harness 自省接口（不属于真实后端，只给 QA 用） */
function handleQaState(req, res) {
  sendJson(req, res, 200, {
    port: PORT,
    scenarios: {
      me: Array.from(ME_SCENARIOS),
      save: Array.from(SAVE_SCENARIOS)
    },
    saved: store.saved,
    log: store.log.slice(-50)
  });
}

/** /oauth/login 在真实环境是 302 到 SSO；harness 里给出可读占位，便于验证按钮可点 */
function handleOauthLogin(req, res) {
  sendText(req, res, 200, [
    '[qa harness] /oauth/login 被点击 —— 真实环境会 302 到 AzureKiln SSO。',
    '',
    '想回到 admin 视图：http://' + HOST + ':' + PORT + '/?mock=admin',
    '想验证登录循环守卫：先访问 /?mock=unauth&guard=1，页面会在 sessionStorage 记录尝试次数。'
  ].join('\n'));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://' + HOST + ':' + PORT);
  const pathname = url.pathname;
  const scenario = resolveScenario(url);

  // 简单 CORS：方便 Playwright / 本地直接 fetch 调试
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  if (pathname === '/api/admin/me' && req.method === 'GET') return handleMe(req, res, scenario);
  if (pathname === '/api/admin/logout' && req.method === 'POST') return handleLogout(req, res);
  if (pathname === '/api/content' && req.method === 'GET') return handleContent(req, res);
  if (pathname.startsWith('/api/admin/content/') && req.method === 'PUT') {
    return handleSave(req, res, pathname.slice('/api/admin/content/'.length), scenario);
  }
  if (pathname === '/__qa/state' && req.method === 'GET') return handleQaState(req, res);
  if (pathname === '/oauth/login' || pathname === '/oauth/logout') return handleOauthLogin(req, res);

  return serveStatic(req, res, pathname);
});

server.listen(PORT, HOST, () => {
  console.log('AzureKiln Admin QA harness');
  console.log('  public/ :', PUBLIC_DIR);
  console.log('  content :', path.join(REPO_ROOT, 'config', 'default-content.js'));
  console.log('  url     : http://' + HOST + ':' + PORT + '/?mock=admin');
  console.log('  scenarios (me):', Array.from(ME_SCENARIOS).join(', '));
  console.log('  scenarios (save):', Array.from(SAVE_SCENARIOS).join(', '));
  console.log('  state   : http://' + HOST + ':' + PORT + '/__qa/state');
});

process.on('SIGINT', () => {
  server.close(() => process.exit(0));
});
