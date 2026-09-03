require('dotenv').config();
const { initDatabase, closePool } = require('../db/init');
const Content = require('../models/Content');
const DEFAULT_CONTENT = require('../config/default-content');

async function seed() {
  const pool = await initDatabase();
  const content = new Content(pool);

  console.log('写入默认站点内容…');
  for (const [key, value] of Object.entries(DEFAULT_CONTENT)) {
    await content.upsert(key, value, 'seed');
    console.log(`✅ ${key}`);
  }

  console.log('\n✨ 初始化完成');
  await closePool(pool);
  process.exit(0);
}

seed().catch((error) => {
  console.error('❌ 初始化失败:', error.message);
  process.exit(1);
});
