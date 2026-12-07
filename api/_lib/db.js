'use strict';

const { neon } = require('@neondatabase/serverless');

let sql;

function getSql() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_UNAVAILABLE');
  if (!sql) sql = neon(process.env.DATABASE_URL);
  return sql;
}

async function query(text, values = []) {
  const result = await getSql().query(text, values, { arrayMode: false, fullResults: true });
  return { rows: result.rows, rowCount: result.rowCount };
}

module.exports = { query };
