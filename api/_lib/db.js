'use strict';

const { neon } = require('@neondatabase/serverless');

let sql;

function getSql() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_UNAVAILABLE');
  if (!sql) sql = neon(process.env.DATABASE_URL);
  return sql;
}

async function query(text, values = []) {
  try {
    const result = await getSql().query(text, values, { arrayMode: false, fullResults: true });
    return { rows: result.rows, rowCount: result.rowCount };
  } catch (error) {
    console.error('DATABASE_QUERY_FAILED', {
      name: error?.name,
      code: error?.code,
      status: error?.status,
      severity: error?.severity,
    });
    throw error;
  }
}

module.exports = { query };
