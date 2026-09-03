const DEFAULT_CONTENT = require('../config/default-content');

/**
 * 站点内容存储：MySQL（site_content 表）或内存（DB_DRIVER=memory）。
 * 每个 section 以 JSON 文本存储，读取时统一回退到默认值。
 */
class Content {
  constructor(pool) {
    this.pool = pool;
    this.memory = new Map(Object.entries(DEFAULT_CONTENT).map(([key, value]) => [key, JSON.stringify(value)]));
  }

  /** 返回全部 section：{ key: 解析后的值 }，缺失的 key 以默认值补齐 */
  async getAll() {
    const result = {};
    for (const [key, value] of Object.entries(DEFAULT_CONTENT)) {
      result[key] = value;
    }

    let rows = [];
    if (this.pool) {
      const [rowsResult] = await this.pool.query('SELECT section_key, content FROM site_content');
      rows = rowsResult;
    } else {
      rows = [...this.memory.entries()].map(([sectionKey, content]) => ({ section_key: sectionKey, content }));
    }

    for (const row of rows) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULT_CONTENT, row.section_key)) {
        continue; // 未知 section 不下发
      }
      try {
        result[row.section_key] = JSON.parse(row.content);
      } catch (error) {
        // 单条损坏时回退默认值，不影响其余内容
      }
    }
    return result;
  }

  /** 写入/更新一个 section */
  async upsert(sectionKey, value, updatedBy) {
    const content = JSON.stringify(value);
    if (this.pool) {
      await this.pool.query(
        'INSERT INTO site_content (section_key, content, updated_by) VALUES (?, ?, ?) ' +
        'ON DUPLICATE KEY UPDATE content = VALUES(content), updated_by = VALUES(updated_by)',
        [sectionKey, content, updatedBy]
      );
    } else {
      this.memory.set(sectionKey, content);
    }
  }
}

module.exports = Content;
