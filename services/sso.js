const SSO_BASE_URL = String(process.env.SSO_BASE_URL || 'http://localhost:3146').replace(/\/+$/, '');

/**
 * 调用 SSO /oauth2/userinfo 校验 access token。
 * 必须区分「令牌失效」与「SSO 不可用」：
 *   - invalid_token：令牌已过期/被撤销，清掉本地令牌让用户重新登录（安全，只跑一轮）；
 *   - unavailable ：网络/超时/5xx，属于服务端故障，绝不能当成未登录把用户再踢回登录页，
 *                   否则 401 -> /oauth/login -> callback -> 401 会形成跳转死循环。
 */
async function fetchUserInfo(accessToken) {
  if (!accessToken) {
    return { ok: false, reason: 'invalid_token', detail: 'session 中没有 access token' };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    let resp;
    try {
      resp = await fetch(`${SSO_BASE_URL}/oauth2/userinfo`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }

    if (resp.status === 401 || resp.status === 403) {
      const text = await resp.text().catch(() => '');
      console.warn('[sso] /oauth2/userinfo 拒绝令牌:', resp.status, text);
      return { ok: false, reason: 'invalid_token', status: resp.status, detail: text };
    }
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      console.error('[sso] /oauth2/userinfo 异常状态:', resp.status, text);
      return { ok: false, reason: 'unavailable', status: resp.status, detail: text };
    }

    const data = await resp.json().catch(() => null);
    if (!data || !data.sub) {
      console.error('[sso] /oauth2/userinfo 响应缺少 sub 字段');
      return { ok: false, reason: 'unavailable', detail: 'userinfo 响应缺少 sub' };
    }
    return { ok: true, data };
  } catch (error) {
    console.error('[sso] /oauth2/userinfo 请求失败:', error.message);
    return { ok: false, reason: 'unavailable', detail: error.message };
  }
}

/**
 * 解析当前请求的登录态。
 * @returns {{state:'ok', user:object}|{state:'anonymous'}|{state:'unavailable', detail:string}}
 */
async function resolveSsoUser(req) {
  if (!req.session) {
    return { state: 'anonymous' };
  }
  if (!req.session.accessToken) {
    return { state: 'anonymous' };
  }

  const result = await fetchUserInfo(req.session.accessToken);
  if (!result.ok) {
    if (result.reason === 'invalid_token') {
      // 令牌已失效：清掉本地令牌，避免每次请求都拿着死令牌重试
      delete req.session.accessToken;
      return { state: 'anonymous' };
    }
    return { state: 'unavailable', detail: result.detail || 'SSO 校验失败' };
  }

  const info = result.data;
  return {
    state: 'ok',
    user: {
      id: info.sub,
      username: info.preferred_username || info.username || '',
      email: info.email || '',
      name: info.name || '',
      avatar: info.picture || '',
      role: info.role || 'user',
      isAdmin: info.isAdmin === true || String(info.role || '').toLowerCase() === 'admin',
      // SSO 只在客户端请求了 roles scope 时才下发角色声明；缺失说明客户端 scope 没配对
      hasRoleClaim: info.role !== undefined || info.isAdmin !== undefined
    }
  };
}

function isAdminUser(user) {
  return Boolean(user && user.isAdmin === true);
}

/** Express 中间件：仅允许 SSO 管理员访问 */
async function requireAdmin(req, res, next) {
  const result = await resolveSsoUser(req);

  if (result.state === 'unavailable') {
    // 502 而不是 401：前端据此展示错误而不是再次跳转登录，从根上切断死循环
    res.status(502).json({
      error: 'sso_unavailable',
      error_description: `无法连接 AzureKiln SSO 校验登录态：${result.detail}`
    });
    return;
  }

  if (result.state === 'anonymous') {
    res.status(401).json({ error: 'unauthorized', error_description: '请先登录 AzureKiln 账号' });
    return;
  }

  if (!isAdminUser(result.user)) {
    res.status(403).json({
      error: 'forbidden',
      error_description: result.user.hasRoleClaim
        ? '仅管理员可访问'
        : '令牌中没有角色信息：请在 SSO 的客户端配置里为 azurekiln-admin 加上 roles scope，然后重新登录'
    });
    return;
  }

  req.ssoUser = result.user;
  next();
}

module.exports = { SSO_BASE_URL, resolveSsoUser, isAdminUser, requireAdmin };
