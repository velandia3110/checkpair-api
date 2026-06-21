import fp from 'fastify-plugin'
import pg from 'pg'

const { Pool } = pg

async function dbPlugin(app) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL })

  await pool.query('SELECT 1')

  app.decorate('db', pool)

  app.addHook('onClose', async () => {
    await pool.end()
  })
}

export default fp(dbPlugin)
