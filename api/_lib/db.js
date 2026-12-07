'use strict';

const { neon, neonConfig } = require('@neondatabase/serverless');

neonConfig.fetchFunction = async (...args) => {
  const response = await fetch(...args);
  if (!response.ok) console.error('DATABASE_HTTP_RESPONSE', { status: response.status });
  return response;
};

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
    const message = typeof error?.message === 'string' ? error.message : '';
    const statusMatch = message.match(/^Server error \\(HTTP status (\\d+)\\):/);
    console.error('DATABASE_QUERY_FAILED', {
      name: error?.name,
      code: error?.code,
      status: error?.status || (statusMatch ? Number(statusMatch[1]) : undefined),
      severity: error?.severity,
      category: message.startsWith('Error connecting to database:') ? 'connection' : statusMatch ? 'http' : 'query',
    });
    throw error;
  }
}

module.exports = { query };
