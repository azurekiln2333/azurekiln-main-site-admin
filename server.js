require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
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
    case 'services':
      return validateArraySection(value, ['icon', 'title', 'desc', 'href']);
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
