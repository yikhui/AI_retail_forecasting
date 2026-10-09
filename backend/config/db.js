const { Pool, types } = require('pg');
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

if (!process.env.SUPABASE_DB_URL) {
  throw new Error('SUPABASE_DB_URL is required. Copy your Supabase Session pooler connection string into backend/.env.');
}
// Preserve numeric and date values expected by the existing frontend.
types.setTypeParser(1700, Number);
types.setTypeParser(20, Number);
types.setTypeParser(1082, value => value);

// Supabase signs database certificates with its own CA, so Node cannot verify them without it.
if (!process.env.SUPABASE_DB_CA_CERT) {
  throw new Error('SUPABASE_DB_CA_CERT is required. Download the CA certificate from Supabase Dashboard > Database Settings > SSL Configuration.');
}
// Relative paths are resolved from the backend folder, so the server can be started from any directory.
const caCertPath = path.resolve(__dirname, '..', process.env.SUPABASE_DB_CA_CERT);
if (!fs.existsSync(caCertPath)) {
  throw new Error(`Supabase CA certificate not found at ${caCertPath}. Check SUPABASE_DB_CA_CERT in backend/.env.`);
}

const connectionUrl = new URL(process.env.SUPABASE_DB_URL);
// Configure TLS explicitly; URL SSL parameters can override pg's ssl options.
for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert']) connectionUrl.searchParams.delete(key);
const pool = new Pool({
  connectionString: connectionUrl.toString(),
  ssl: {
    rejectUnauthorized: true,
    ca: fs.readFileSync(caCertPath, 'utf8')
  },
  max: 10,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 30000
});
pool.on('error', error => console.error('Unexpected Supabase database error:', error.message));
module.exports = pool;
