'use strict';

const { Pool } = require('@neondatabase/serverless');

let pool;

function getPool() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_UNAVAILABLE');
  if (!pool) pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  return pool;
}

async function query(text, values = []) {
  return getPool().query(text, values);
}

module.exports = { query };
