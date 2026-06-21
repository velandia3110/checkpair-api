import pg from 'pg'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const __dir = dirname(fileURLToPath(import.meta.url))

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

await pool.query(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    filename TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
`)

const { rows: applied } = await pool.query('SELECT filename FROM schema_migrations')
const appliedSet = new Set(applied.map((r) => r.filename))

const migrations = ['001_initial.sql', '002_remove_fcm_token.sql']

for (const file of migrations) {
  if (appliedSet.has(file)) continue
  const sql = readFileSync(join(__dir, 'migrations', file), 'utf8')
  await pool.query('BEGIN')
  try {
    await pool.query(sql)
    await pool.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file])
    await pool.query('COMMIT')
    console.log(`Applied: ${file}`)
  } catch (err) {
    await pool.query('ROLLBACK')
    console.error(`Failed: ${file}`, err.message)
    process.exit(1)
  }
}

await pool.end()
console.log('Migrations complete')
