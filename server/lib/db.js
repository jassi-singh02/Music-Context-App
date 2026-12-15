const { Pool } = require('pg');

// One pool per process. Null when DATABASE_URL isn't set yet.
function createDb(databaseUrl) {
  if (!databaseUrl) {
    return {
      configured: false,
      async check() { return 'unconfigured'; },
      async close() {},
    };
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    max: 5,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  });
  // An idle client erroring (e.g. the DB restarting) must not crash the process.
  pool.on('error', error => console.error('Postgres pool error:', error.message));

  return {
    configured: true,
    query: (text, params) => pool.query(text, params),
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
