const { Pool, types } = require('pg');

// Keep DATE columns as 'YYYY-MM-DD' strings; parsing them into JS Dates shifts
// them by the server's time zone.
types.setTypeParser(1082, value => value);

// One pool per database. Null when DATABASE_URL isn't set yet.
function createDb(databaseUrl, { max = 5 } = {}) {
  if (!databaseUrl) {
    return {
      configured: false,
      async check() { return 'unconfigured'; },
      async close() {},
    };
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    max,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  });
  // An idle client erroring (e.g. the DB restarting) must not crash the process.
  pool.on('error', error => console.error('Postgres pool error:', error.message));

  return {
    configured: true,
    query: (text, params) => pool.query(text, params),
    // Runs fn(client) inside BEGIN/COMMIT; rolls back if it throws.
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
    async check() {
      try {
        await pool.query('SELECT 1');
        return 'ok';
      } catch (error) {
        console.error('Database check failed:', error.message);
        return 'down';
      }
    },
    close: () => pool.end(),
  };
}

module.exports = { createDb };
