import { z } from 'zod'

const registerSchema = z.object({
  userId: z.string().uuid(),
  displayName: z.string().min(1).max(24),
})

export default async function authRoutes(app) {
  app.post('/register', async (request, reply) => {
    const body = registerSchema.parse(request.body)

    await app.db.query(
      `INSERT INTO users (id, display_name)
       VALUES ($1, $2)
       ON CONFLICT (id) DO UPDATE
         SET display_name = EXCLUDED.display_name,
             updated_at = NOW()`,
      [body.userId, body.displayName]
    )

    const token = app.jwt.sign({ sub: body.userId }, { expiresIn: '90d' })
    return reply.status(200).send({ token })
  })

  app.put('/profile', { onRequest: [app.authenticate] }, async (request, reply) => {
    const schema = z.object({
      displayName: z.string().min(1).max(24).optional(),
    })
    const body = schema.parse(request.body)
    const userId = request.user.sub

    if (!body.displayName) return reply.status(204).send()

    await app.db.query(
      'UPDATE users SET display_name = $1 WHERE id = $2',
      [body.displayName, userId]
    )

    return reply.status(204).send()
  })
}
