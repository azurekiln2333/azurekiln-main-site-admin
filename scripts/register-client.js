#!/usr/bin/env node
/**
 * 在 AzureKiln OAuth2 服务中注册 admin 面板为客户端。
 * 需要在 SSO 的管理员面板中先创建一个管理员账号，然后使用其会话 Cookie 调用此脚本。
 *
 * 用法：
 *   SSO_BASE_URL=https://sso.azurekiln.cn SSO_COOKIE="your_session_cookie" node scripts/register-client.js
 *
 * 或者本地开发：
 *   SSO_COOKIE="your_session_cookie" node scripts/register-client.js
 */

require('dotenv').config();

const SSO_BASE_URL = String(process.env.SSO_BASE_URL || 'http://localhost:3146').replace(/\/+$/, '');
const PUBLIC_BASE_URL = String(process.env.PUBLIC_BASE_URL || 'http://localhost:3147').replace(/\/+$/, '');
const ADMIN_CLIENT_ID = process.env.ADMIN_CLIENT_ID || 'azurekiln-admin';
const SSO_COOKIE = process.env.SSO_COOKIE || '';

if (!SSO_COOKIE) {
  console.error('❌ 请设置 SSO_COOKIE 环境变量（SSO 管理员的会话 Cookie）');
  console.error('   获取方式：在浏览器中登录 SSO 管理员账号，从 DevTools > Application > Cookies 中复制会话 Cookie 值');
  process.exit(1);
}

const clientData = {
  id: ADMIN_CLIENT_ID,
  name: 'AzureKiln Admin',
  secret: require('crypto').randomBytes(32).toString('hex'),
  redirectUris: [`${PUBLIC_BASE_URL}/oauth/callback`],
  scopes: ['openid', 'profile'],
  isActive: true
};

async function main() {
  console.log(`📋 注册 OAuth2 客户端: ${ADMIN_CLIENT_ID}`);
  console.log(`   SSO: ${SSO_BASE_URL}`);
  console.log(`   回调地址: ${PUBLIC_BASE_URL}/oauth/callback`);

  const resp = await fetch(`${SSO_BASE_URL}/api/clients`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Cookie': SSO_COOKIE
    },
    body: JSON.stringify(clientData)
  });

  const data = await resp.json();

  if (!resp.ok) {
    if (resp.status === 409) {
      console.log('⚠️  客户端已存在，尝试更新...');
      const updateResp = await fetch(`${SSO_BASE_URL}/api/clients/${ADMIN_CLIENT_ID}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': SSO_COOKIE
        },
        body: JSON.stringify({
          name: clientData.name,
          redirectUris: clientData.redirectUris,
          scopes: clientData.scopes,
          isActive: clientData.isActive
        })
      });
      const updateData = await updateResp.json();
      if (!updateResp.ok) {
        console.error('❌ 更新失败:', updateData.error_description || updateData.error);
        process.exit(1);
      }
      console.log('✅ 客户端已更新');
      console.log(`   客户端 ID: ${ADMIN_CLIENT_ID}`);
      console.log(`   回调地址: ${clientData.redirectUris.join(', ')}`);
      return;
    }
    console.error('❌ 注册失败:', data.error_description || data.error);
    process.exit(1);
  }

  console.log('✅ 客户端注册成功');
  console.log(`   客户端 ID: ${ADMIN_CLIENT_ID}`);
  console.log(`   客户端密钥: ${data.clientSecret}`);
  console.log(`   回调地址: ${clientData.redirectUris.join(', ')}`);
  console.log('');
  console.log('请将以下配置添加到 azurekiln-admin/.env：');
  console.log(`   ADMIN_CLIENT_ID=${ADMIN_CLIENT_ID}`);
  console.log(`   PUBLIC_BASE_URL=${PUBLIC_BASE_URL}`);
}

main().catch(error => {
  console.error('❌ 错误:', error.message);
  process.exit(1);
});
