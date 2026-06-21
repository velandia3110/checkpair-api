export default async function inviteRoutes(app) {
  app.post('/join/:token', { onRequest: [app.authenticate] }, async (request, reply) => {
    const userId = request.user.sub
    const { token } = request.params

    const { rows } = await app.db.query(
      'SELECT * FROM lists WHERE invite_token = $1',
      [token]
    )
    if (rows.length === 0) return reply.status(404).send({ error: 'Invalid invite link' })

    const list = rows[0]

    const existing = await app.db.query(
      'SELECT 1 FROM list_members WHERE list_id = $1 AND user_id = $2',
      [list.id, userId]
    )

    if (existing.rowCount === 0) {
      const memberCount = await app.db.query(
        'SELECT COUNT(*) FROM list_members WHERE list_id = $1',
        [list.id]
      )
      if (Number(memberCount.rows[0].count) >= 2) {
        return reply.status(409).send({ error: 'List already has 2 members' })
      }

      await app.db.query(
        'INSERT INTO list_members (list_id, user_id) VALUES ($1, $2)',
        [list.id, userId]
      )

      if (app.notify) {
        const { rows: joiner } = await app.db.query(
          'SELECT display_name FROM users WHERE id = $1', [userId]
        )
        await app.notify.sendPush(
          [list.owner_id],
          'CheckPair',
          `¡${joiner[0].display_name} se unió a "${list.name}"!`,
          { listId: list.id }
        )
      }
    }

    const { rows: members } = await app.db.query(
      `SELECT u.id, u.display_name FROM users u
       JOIN list_members lm ON lm.user_id = u.id
       WHERE lm.list_id = $1`,
      [list.id]
    )

    return { ...list, members }
  })
}
