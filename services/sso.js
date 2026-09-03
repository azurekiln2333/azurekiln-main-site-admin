const SSO_BASE_URL = String(process.env.SSO_BASE_URL || 'http://localhost:3146').replace(/\/+$/, '');

/**
 * 通过 AzureKiln OAuth2 服务的会话 Cookie 鉴权。
 * 浏览器与后台同属 *.azurekiln.cn 站点，SameSite=Lax 的 SSO 会话 Cookie
 * 会随同站请求携带；这里把 Cookie 原样转发给 SSO 的 /api/me 校验。
 */
async function fetchSsoUser(cookieHeader) {
  if (!cookieHeader) {
    return null;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(`${SSO_BASE_URL}/api/me`, {
      headers: { cookie: cookieHeader },
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!resp.ok) {
      return null;
    }
    const data = await resp.json();
    return (data && data.user && !data.user.banned) ? data.user : null;
  } catch (error) {
    return null; // SSO 不可达时按未登录处理，不阻塞公开接口
  }
}

function isAdminUser(user) {
  return Boolean(user && String(user.role || '').toLowerCase() === 'admin' && user.isAdmin !== false);
}

/** Express 中间件：仅允许 SSO 管理员访问 */
async function requireAdmin(req, res, next) {
  const user = await fetchSsoUser(req.headers.cookie || '');
  if (!user) {
    res.status(401).json({ error: 'unauthorized', error_description: '请先登录 AzureKiln 账号' });
    return;
  }
  if (!isAdminUser(user)) {
    res.status(403).json({ error: 'forbidden', error_description: '仅管理员可访问' });
    return;
  }
  req.ssoUser = user;
  next();
}

module.exports = { SSO_BASE_URL, fetchSsoUser, isAdminUser, requireAdmin };
