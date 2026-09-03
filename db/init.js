require('dotenv').config();
const mysql = require('mysql2/promise');

const DB_DRIVER = String(process.env.DB_DRIVER || 'mysql').trim().toLowerCase();
const DB_NAME = process.env.DB_NAME || 'azurekiln_admin';

/**
 * 初始化数据库：MySQL 模式返回连接池（并确保表存在），memory 模式返回 null。
 */
async function initDatabase() {
  if (DB_DRIVER === 'memory') {
    console.log('🧠 DB_DRIVER=memory：使用内存存储，服务停止后数据清空');
    return null;
  }

  const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4_unicode_ci'
  });

  await pool.query(`
    CREATE TABLE IF NOT EXISTS site_content (
      section_key VARCHAR(64) NOT NULL PRIMARY KEY,
      content MEDIUMTEXT NOT NULL,
      updated_by VARCHAR(190) NOT NULL DEFAULT '',
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  console.log(`🗄️  MySQL 已连接，表 site_content 就绪（${DB_NAME}）`);
  return pool;
}

async function closePool(pool) {
  if (pool && typeof pool.end === 'function') {
    await pool.end();
  }
}

module.exports = { initDatabase, closePool, DB_DRIVER };
