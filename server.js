require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const { initDatabase } = require('./db/init');
const Content = require('./models/Content');
const DEFAULT_CONTENT = require('./config/default-content');
const { SSO_BASE_URL, requireAdmin } = require('./services/sso');

const PORT = Number(process.env.PORT || 3147);

const app = express();
app.use(express.json({ limit: '256kb' }));
app.use(cors({
  origin: true,
  credentials: true
}));

const ADMIN_CLIENT_ID = process.env.ADMIN_CLIENT_ID || 'azurekiln-admin';
const ADMIN_CLIENT_SECRET = process.env.ADMIN_CLIENT_SECRET || '';
const PUBLIC_BASE_URL = String(process.env.PUBLIC_BASE_URL || 'http://localhost:' + PORT).replace(/\/+$/, '');

app.set('trust proxy', 1);

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.SESSION_SECRET) {
  console.warn('[session] SESSION_SECRET not set in env, using a random one. Sessions will be lost on restart.');
}

app.use(require('express-session')({
  name: 'admin.sid',
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: String(process.env.COOKIE_SECURE || '').toLowerCase() === 'true',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000
  }
}));

let content;

/** 允许编辑的 section 白名单 */
const SECTION_KEYS = Object.keys(DEFAULT_CONTENT);

/** 仅允许字符串字段的对象数组（header_nav 的 href 可为空） */
function validateArraySection(value, fields, optionalFields = []) {
  if (!Array.isArray(value) || value.length === 0) {
    return '必须是非空数组';
  }
  if (value.length > 50) {
    return '条目数量过多（上限 50）';
  }
  for (const item of value) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return '条目必须是对象';
    }
    for (const field of fields) {
      if (typeof item[field] !== 'string' || !item[field].trim()) {
        return `缺少必填字符串字段：${field}`;
      }
      if (item[field].length > 500) {
        return `字段 ${field} 超长`;
      }
    }
    for (const field of optionalFields) {
      if (item[field] !== undefined && typeof item[field] !== 'string') {
        return `字段 ${field} 必须是字符串`;
      }
    }
  }
  return null;
}

function validateAboutParagraphs(value) {
  if (!Array.isArray(value) || value.length === 0) {
    return '必须是非空数组';
  }
  if (value.length > 20) {
    return '段落数量过多（上限 20）';
  }
  for (const paragraph of value) {
    if (typeof paragraph !== 'string' || !paragraph.trim()) {
      return '段落必须是非空字符串';
    }
    if (paragraph.length > 2000) {
      return '单个段落超过 2000 字';
    }
  }
  return null;
}

/** 校验 section 值，返回错误信息或 null */
function validateSection(sectionKey, value) {
  switch (sectionKey) {
    case 'header_nav':
      if (!Array.isArray(value) || value.length === 0) return '必须是非空数组';
      for (const item of value) {
        if (!item || typeof item.label !== 'string' || !item.label.trim()) return '缺少 label';
        if (!['home', 'nav', 'link'].includes(item.type)) return 'type 必须是 home / nav / link';
        if (item.type === 'link' && (typeof item.href !== 'string' || !item.href.trim())) return '链接项缺少 href';
        if (typeof item.href !== 'string') return 'href 必须是字符串';
      }
      return null;
    case 'socials':
      return validateArraySection(value, ['icon', 'label', 'href']);
    case 'softwares':
      return validateArraySection(value, ['icon', 'title', 'href'], ['theme']);
    case 'tech_supports':
      return validateArraySection(value, ['icon', 'title', 'subtitle', 'href']);
    case 'about_paragraphs':
      return validateAboutParagraphs(value);
    case 'site_notice': {
      if (!Array.isArray(value) || value.length > 5) {
        return '必须是不超过 5 条的数组（空数组表示不显示公告）';
      }
      for (const item of value) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          return '条目必须是对象';
        }
        if (typeof item.text !== 'string' || !item.text.trim()) {
          return '缺少公告文本 text';
        }
        if (item.text.length > 300) {
          return '公告文本超过 300 字';
        }
        if (item.href !== undefined && item.href !== '' &&
            (typeof item.href !== 'string' || !(/^(https?:\/\/|\/)/.test(item.href)))) {
          return 'href 必须以 / 或 http(s):// 开头';
        }
      }
      return null;
    }
    case 'friends':
      return validateArraySection(value, ['name', 'href'], ['desc', 'avatar']);
    default:
      return '未知的 section';
  }
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

// 公开：前端登录引导所需的 SSO 地址
app.get('/api/config', (req, res) => {
  res.json({ ssoBaseUrl: SSO_BASE_URL });
});

// 公开：主站服务端拉取全部内容
app.get('/api/content', async (req, res, next) => {
  try {
    res.json({ sections: await content.getAll() });
  } catch (error) {
    next(error);
  }
});

// 管理端：当前登录用户（前端显示登录态）
app.get('/api/admin/me', requireAdmin, (req, res) => {
  const { id, username, email, name, avatar, role, isAdmin } = req.ssoUser;
  res.json({ user: { id, username, email, name, avatar, role, isAdmin } });
});

app.post('/api/admin/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ ok: true });
  });
});

app.get('/api/admin/debug', async (req, res) => {
  // Force session creation to test if express-session is working
  if (req.session) {
    req.session.testVisit = (req.session.testVisit || 0) + 1;
  }

  const info = {
    version: '20260909-session-top',
    hasSession: Boolean(req.session),
    sessionId: req.session ? req.session.id : null,
    testVisit: req.session ? req.session.testVisit : null,
    hasAccessToken: Boolean(req.session && req.session.accessToken),
    accessTokenPrefix: req.session && req.session.accessToken ? req.session.accessToken.slice(0, 20) + '...' : null,
    cookies: Object.keys(req.cookies || {}),
    config: {
      SSO_BASE_URL,
      PUBLIC_BASE_URL,
      ADMIN_CLIENT_ID,
      hasClientSecret: Boolean(ADMIN_CLIENT_SECRET),
      trustProxy: app.get('trust proxy'),
      protocol: req.protocol,
      secure: req.secure
    }
  };

  if (info.hasAccessToken) {
    try {
      const resp = await fetch(`${SSO_BASE_URL}/oauth2/userinfo`, {
        headers: { Authorization: `Bearer ${req.session.accessToken}` }
      });
      info.userinfoStatus = resp.status;
      info.userinfoBody = await resp.json().catch(() => null);
    } catch (e) {
      info.userinfoError = e.message;
    }
  }

  res.json(info);
});

// 管理端：更新一个 section
app.put('/api/admin/content/:key', requireAdmin, async (req, res, next) => {
  try {
    const sectionKey = String(req.params.key || '');
    if (!SECTION_KEYS.includes(sectionKey)) {
      return res.status(404).json({ error: 'not_found', error_description: '未知的 section' });
    }
    const value = req.body && req.body.value;
    const error = validateSection(sectionKey, value);
    if (error) {
      return res.status(400).json({ error: 'invalid_content', error_description: error });
    }
    const updatedBy = req.ssoUser.email || req.ssoUser.username || '';
    await content.upsert(sectionKey, value, updatedBy);
    res.json({ ok: true, section: sectionKey });
  } catch (error) {
    next(error);
  }
});

const oauthStates = new Map();

app.get('/oauth/login', (req, res) => {
  const state = crypto.randomBytes(24).toString('hex');
  oauthStates.set(state, Date.now());
  for (const [key, ts] of oauthStates) {
    if (Date.now() - ts > 10 * 60 * 1000) oauthStates.delete(key);
  }
  const callbackUrl = `${PUBLIC_BASE_URL}/oauth/callback`;
  const params = new URLSearchParams({
    client_id: ADMIN_CLIENT_ID,
    redirect_uri: callbackUrl,
    scope: 'openid profile',
    state,
    response_type: 'code'
  });
  res.redirect(`${SSO_BASE_URL}/oauth2/authorize?${params}`);
});

app.get('/oauth/callback', async (req, res, next) => {
  try {
    const state = String(req.query.state || '');
    const code = String(req.query.code || '');
    const errParam = String(req.query.error || '');

    if (errParam) {
      console.error('[OAuth callback] SSO returned error:', errParam, req.query.error_description);
      return res.redirect(`/?error=${encodeURIComponent(errParam)}`);
    }

    if (!state || !oauthStates.has(state)) {
      console.error('[OAuth callback] Invalid state:', state);
      return res.redirect('/?error=invalid_state');
    }
    if (!code) {
      console.error('[OAuth callback] Missing code');
      return res.redirect('/?error=missing_code');
    }
    oauthStates.delete(state);

    const callbackUrl = `${PUBLIC_BASE_URL}/oauth/callback`;
    console.log('[OAuth callback] Exchanging code, redirect_uri:', callbackUrl, 'client_id:', ADMIN_CLIENT_ID);

    const tokenResp = await fetch(`${SSO_BASE_URL}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: callbackUrl,
        client_id: ADMIN_CLIENT_ID,
        client_secret: ADMIN_CLIENT_SECRET
      })
    });

    if (!tokenResp.ok) {
      const errText = await tokenResp.text().catch(() => '');
      console.error('[OAuth callback] Token exchange failed:', tokenResp.status, errText);
      return res.redirect('/?error=token_exchange_failed');
    }

    const tokens = await tokenResp.json();
    console.log('[OAuth callback] Token exchange OK, scopes:', tokens.scope);

    req.session.accessToken = tokens.access_token;
    req.session.save((saveErr) => {
      if (saveErr) {
        console.error('[OAuth callback] Session save failed:', saveErr);
        return res.redirect('/?error=session_save_failed');
      }
      res.redirect('/');
    });
  } catch (error) {
    next(error);
  }
});

app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'internal_error', error_description: '服务器内部错误' });
});

async function main() {
  const pool = await initDatabase();
  content = new Content(pool);
  app.listen(PORT, () => {
    console.log(`✅ AzureKiln Admin 已启动: ${process.env.PUBLIC_BASE_URL || 'http://localhost:' + PORT}`);
    console.log(`   管理面板: /   内容 API: /api/content   SSO: ${SSO_BASE_URL}`);
  });
}

main().catch((error) => {
  console.error('启动失败:', error.message);
  console.error('如本机无 MySQL，可用 DB_DRIVER=memory npm start 启动演示模式');
  process.exit(1);
});
