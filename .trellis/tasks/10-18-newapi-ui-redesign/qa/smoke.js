#!/usr/bin/env node
/**
 * Harness 自测：node qa/smoke.js
 *
 * 起一个临时端口的 preview-server，逐个打接口，确认
 *   静态托管、/api/content 形状、四个 gate 场景的 status、保存成功/失败分支
 * 都符合预期。失败时进程退出码为 1，方便在 QA 报告里引用。
 */
'use strict';

const { spawn } = require('child_process');
const path = require('path');

const PORT = Number(process.env.QA_SMOKE_PORT || 4199);
const BASE = 'http://127.0.0.1:' + PORT;
const serverPath = path.join(__dirname, 'preview-server.js');

let failures = 0;
function check(name, ok, detail) {
  if (ok) {
    console.log('  ok   ' + name);
  } else {
    failures += 1;
    console.log('  FAIL ' + name + (detail ? ' -> ' + detail : ''));
  }
}

async function waitForServer(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(BASE + '/__qa/state');
      if (resp.ok) return;
    } catch (error) { /* 还没起来 */ }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('preview-server 未在 ' + timeoutMs + 'ms 内启动');
}

async function run() {
  const child = spawn(process.execPath, [serverPath], {
    env: Object.assign({}, process.env, { QA_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', () => {});
  child.stderr.on('data', (chunk) => process.stderr.write(chunk));

  try {
    await waitForServer(8000);

    console.log('static');
    const page = await fetch(BASE + '/');
    const html = await page.text();
    check('/ returns admin.html', page.status === 200 && html.includes('id="app"'), 'status ' + page.status);
    check('admin.html has no stale script tag', html.includes('createApp'));

    console.log('/api/content');
    const content = await fetch(BASE + '/api/content');
    const contentBody = await content.json();
    const keys = Object.keys(contentBody.sections || {});
    check('sections shape', content.status === 200 && keys.length === 7, keys.join(','));
    check('header_nav from default-content', contentBody.sections.header_nav[0].label === '首页');

    console.log('/api/admin/me scenarios');
    for (const [mock, expected] of [['admin', 200], ['nonadmin', 403], ['unauth', 401], ['sso', 502], ['error', 500]]) {
      const resp = await fetch(BASE + '/api/admin/me?mock=' + mock);
      check('mock=' + mock + ' -> ' + expected, resp.status === expected, 'got ' + resp.status);
    }
    const adminMe = await (await fetch(BASE + '/api/admin/me?mock=admin')).json();
    check('me.user.isAdmin', adminMe.user && adminMe.user.isAdmin === true);

    console.log('PUT /api/admin/content/:key');
    const saved = await fetch(BASE + '/api/admin/content/socials?mock=admin', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: [{ icon: 'share', label: '微博QA', href: '/my_wb' }] })
    });
    check('valid save -> 200', saved.status === 200);
    const afterContent = await (await fetch(BASE + '/api/content')).json();
    check('save persisted in memory', afterContent.sections.socials[0].label === '微博QA');

    const emptySave = await fetch(BASE + '/api/admin/content/socials?mock=admin', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: [] })
    });
    check('invalid save -> 400', emptySave.status === 400);

    const unknown = await fetch(BASE + '/api/admin/content/nope?mock=admin', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: [] })
    });
    check('unknown section -> 404', unknown.status === 404);

    for (const [mock, expected] of [['save400', 400], ['save403', 403], ['save500', 500], ['save502', 502]]) {
      const resp = await fetch(BASE + '/api/admin/content/about_paragraphs?mock=' + mock, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: ['x'] })
      });
      check('mock=' + mock + ' -> ' + expected, resp.status === expected, 'got ' + resp.status);
    }

    console.log('POST /api/admin/logout');
    const logout = await fetch(BASE + '/api/admin/logout', { method: 'POST' });
    check('logout -> 200 {ok:true}', logout.status === 200 && (await logout.json()).ok === true);

    console.log('/oauth/login');
    const login = await fetch(BASE + '/oauth/login');
    check('placeholder -> 200', login.status === 200);

    console.log('/__qa/state');
    const state = await (await fetch(BASE + '/__qa/state')).json();
    check('state lists save scenarios', state.scenarios.save.includes('save502'));
  } finally {
    child.kill();
  }

  if (failures) {
    console.log('\n' + failures + ' check(s) failed');
    process.exit(1);
  }
  console.log('\nall smoke checks passed');
}

run().catch((error) => {
  console.error('smoke failed:', error.message);
  process.exit(1);
});
