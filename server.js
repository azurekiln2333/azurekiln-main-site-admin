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
const PUBLIC_BASE_URL = String(process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
const COOKIE_SECURE = String(process.env.COOKIE_SECURE || '').toLowerCase() === 'true';

app.set('trust proxy', 1);

/**
 * 回调地址基准 URL。
 * 优先用 PUBLIC_BASE_URL；未配置时按当前请求推导（反代后依赖 trust proxy 读取 X-Forwarded-*）。
 * 这样可避免 PUBLIC_BASE_URL 与 SSO 注册的 redirect_uri 不一致导致 invalid_redirect_uri。
 */
function resolveBaseUrl(req) {
  if (PUBLIC_BASE_URL) return PUBLIC_BASE_URL;
  const proto = req.get('x-forwarded-proto') || req.protocol;
  return `${proto}://${req.get('host')}`;
}

/** 回调跳转一律禁止缓存，否则浏览器可能复用旧的 302 造成来回跳 */
function redirectNoStore(res, location) {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.set('Pragma', 'no-cache');
  res.redirect(location);
}

/**
 * PKCE（RFC 7636）。
 * AzureKiln SSO 强制要求 code_challenge_method=S256，且 code_challenge 必须是
 * sha256(code_verifier) 的 base64url（43 字符）；缺任一项授权请求会被
 * invalid_request 拒绝，令牌交换也会因 code_verifier 校验失败返回 invalid_grant。
 */
function createPkcePair() {
  // 32 字节随机数的 base64url 恰好 43 字符，同时满足 verifier(43-128) 与 challenge(43) 的长度要求
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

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
    secure: COOKIE_SECURE,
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
      resolvedBaseUrl: resolveBaseUrl(req),
      callbackUrl: `${resolveBaseUrl(req)}/oauth/callback`,
      ADMIN_CLIENT_ID,
      hasClientSecret: Boolean(ADMIN_CLIENT_SECRET),
      cookieSecure: COOKIE_SECURE,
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

// state -> { createdAt, codeVerifier }：code_verifier 必须跨重定向保存到令牌交换那一步
const oauthStates = new Map();

app.get('/oauth/login', (req, res) => {
  const state = crypto.randomBytes(24).toString('hex');
  const { codeVerifier, codeChallenge } = createPkcePair();
  oauthStates.set(state, { createdAt: Date.now(), codeVerifier });
  for (const [key, entry] of oauthStates) {
    if (Date.now() - entry.createdAt > 10 * 60 * 1000) oauthStates.delete(key);
  }
  const callbackUrl = `${resolveBaseUrl(req)}/oauth/callback`;
  const params = new URLSearchParams({
    client_id: ADMIN_CLIENT_ID,
    redirect_uri: callbackUrl,
    // roles 是自定义 scope：SSO 只在客户端显式请求时才会在 userinfo / id_token 里下发 role、isAdmin
    scope: 'openid profile roles',
    state,
    response_type: 'code',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256'
  });
  redirectNoStore(res, `${SSO_BASE_URL}/oauth2/authorize?${params}`);
});

app.get('/oauth/callback', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');

    const state = String(req.query.state || '');
    const code = String(req.query.code || '');
    const errParam = String(req.query.error || '');

    if (errParam) {
      console.error('[OAuth callback] SSO 返回错误:', errParam, req.query.error_description);
      return redirectNoStore(res, `/?error=${encodeURIComponent(errParam)}`);
    }

    const stateEntry = state ? oauthStates.get(state) : null;
    if (!stateEntry) {
      console.error('[OAuth callback] state 校验失败:', state);
      return redirectNoStore(res, '/?error=invalid_state');
    }
    if (!code) {
      console.error('[OAuth callback] 缺少 code');
      return redirectNoStore(res, '/?error=missing_code');
    }
    oauthStates.delete(state);

    // 提前拦截「Cookie 永远写不进去」的配置错误：这是死循环最常见的原因
    if (COOKIE_SECURE && !req.secure) {
      console.error('[OAuth callback] COOKIE_SECURE=true 但当前请求不是 HTTPS。');
      console.error('  浏览器会丢弃 admin.sid，登录成功后仍无会话，页面将在 admin 与 SSO 之间无限跳转。');
      console.error('  修复：为站点启用 HTTPS，或去掉 COOKIE_SECURE（HTTP 环境必须为 false）。');
      return redirectNoStore(res, '/?error=insecure_cookie_config');
    }

    const callbackUrl = `${resolveBaseUrl(req)}/oauth/callback`;
    console.log('[OAuth callback] 交换令牌，redirect_uri:', callbackUrl, 'client_id:', ADMIN_CLIENT_ID);

    if (!ADMIN_CLIENT_SECRET) {
      console.error('[OAuth callback] ADMIN_CLIENT_SECRET 未配置，SSO 会拒绝客户端认证（invalid_client）。');
    }

    const tokenResp = await fetch(`${SSO_BASE_URL}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: callbackUrl,
        client_id: ADMIN_CLIENT_ID,
        client_secret: ADMIN_CLIENT_SECRET,
        code_verifier: stateEntry.codeVerifier
      })
    });

    if (!tokenResp.ok) {
      const errBody = await tokenResp.json().catch(() => null);
      const errText = errBody ? JSON.stringify(errBody) : '';
      console.error('[OAuth callback] 令牌交换失败:', tokenResp.status, errText);

      let reason = 'token_exchange_failed';
      if (tokenResp.status === 401) {
        reason = 'invalid_client_credentials';
      } else if (errBody && errBody.error_key === 'oauth.pkce.verifier_invalid') {
        reason = 'pkce_verifier_invalid';
      } else if (errBody && errBody.error_key === 'auth.request.invalid_redirect_uri') {
        reason = 'invalid_redirect_uri';
      }
      return redirectNoStore(res, `/?error=${reason}`);
    }

    const tokens = await tokenResp.json();
    if (!tokens.access_token) {
      console.error('[OAuth callback] 令牌响应缺少 access_token');
      return redirectNoStore(res, '/?error=missing_access_token');
    }
    console.log('[OAuth callback] 令牌交换成功，scope:', tokens.scope);

    req.session.accessToken = tokens.access_token;
    req.session.save((saveErr) => {
      if (saveErr) {
        console.error('[OAuth callback] session 保存失败:', saveErr);
        return redirectNoStore(res, '/?error=session_save_failed');
      }
      redirectNoStore(res, '/');
    });
  } catch (error) {
    next(error);
  }
});

// 管理端：清掉本地会话后回到登录页（用于循环保护后的手动重试）
app.get('/oauth/logout', (req, res) => {
  req.session.destroy(() => {
    redirectNoStore(res, '/');
  });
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
    console.log(`✅ AzureKiln Admin 已启动: ${PUBLIC_BASE_URL || 'http://localhost:' + PORT}`);
    console.log(`   管理面板: /   内容 API: /api/content   SSO: ${SSO_BASE_URL}`);
    console.log(`   回调地址: ${PUBLIC_BASE_URL ? PUBLIC_BASE_URL : '<按请求推导>'}/oauth/callback`);

    if (!ADMIN_CLIENT_SECRET) {
      console.warn('⚠️  ADMIN_CLIENT_SECRET 未配置：令牌交换会返回 invalid_client，将无法登录后台。');
      console.warn('   请在 .env 中填写 SSO 注册该客户端时生成的密钥（或先执行 npm run register-client）。');
    }
    if (COOKIE_SECURE) {
      console.warn('⚠️  COOKIE_SECURE=true：只有 HTTPS 请求才能写入 admin.sid。');
      console.warn('   HTTP 环境下必须改为 false，否则登录后会立刻掉线并在 admin 与 SSO 之间无限跳转。');
    }
  });
}

main().catch((error) => {
  console.error('启动失败:', error.message);
  console.error('如本机无 MySQL，可用 DB_DRIVER=memory npm start 启动演示模式');
  process.exit(1);
});
