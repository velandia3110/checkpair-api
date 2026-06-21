import { z } from 'zod'

const createSchema = z.object({
  name: z.string().min(1).max(40),
  category: z.enum(['home', 'travel', 'goals', 'entertainment', 'shopping', 'other']),
  icon: z.string().min(1).max(8),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  itemType: z.enum(['task', 'text', 'number', 'date']),
})

const updateSchema = z.object({
  name: z.string().min(1).max(40).optional(),
  icon: z.string().min(1).max(8).optional(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
})

export default async function listRoutes(app) {
  const authenticate = { onRequest: [app.authenticate] }

  app.get('/', authenticate, async (request) => {
    const userId = request.user.sub
    const { rows } = await app.db.query(
      `SELECT
         l.id, l.name, l.category, l.icon, l.color, l.item_type,
         l.invite_token, l.owner_id, l.created_at, l.updated_at,
         COUNT(i.id) FILTER (WHERE i.deleted_at IS NULL) AS total_items,
         COUNT(i.id) FILTER (WHERE i.completed_at IS NOT NULL AND i.deleted_at IS NULL) AS completed_items,
         json_agg(json_build_object('id', u.id, 'displayName', u.display_name)) AS members
       FROM lists l
       JOIN list_members lm ON lm.list_id = l.id AND lm.user_id = $1
       LEFT JOIN items i ON i.list_id = l.id
       LEFT JOIN list_members lm2 ON lm2.list_id = l.id
       LEFT JOIN users u ON u.id = lm2.user_id
       GROUP BY l.id
       ORDER BY l.updated_at DESC`,
      [userId]
    )
    return rows
  })

  app.post('/', authenticate, async (request, reply) => {
    const body = createSchema.parse(request.body)
    const userId = request.user.sub

    const { rows } = await app.db.query(
      `WITH new_list AS (
         INSERT INTO lists (name, category, icon, color, item_type, owner_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *
       ), member AS (
         INSERT INTO list_members (list_id, user_id)
         SELECT id, $6 FROM new_list
       )
       SELECT * FROM new_list`,
      [body.name, body.category, body.icon, body.color, body.itemType, userId]
    )

    return reply.status(201).send(rows[0])
  })

  app.put('/:id', authenticate, async (request, reply) => {
    const body = updateSchema.parse(request.body)
    const userId = request.user.sub
    const { id } = request.params

    const member = await app.db.query(
      'SELECT 1 FROM list_members WHERE list_id = $1 AND user_id = $2',
      [id, userId]
    )
    if (member.rowCount === 0) return reply.status(403).send({ error: 'Not a member' })

    const fields = []
    const values = []
    let idx = 1

    if (body.name) { fields.push(`name = $${idx++}`); values.push(body.name) }
    if (body.icon) { fields.push(`icon = $${idx++}`); values.push(body.icon) }
    if (body.color) { fields.push(`color = $${idx++}`); values.push(body.color) }

    if (fields.length === 0) return reply.status(204).send()

    values.push(id)
    const { rows } = await app.db.query(
      `UPDATE lists SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
      values
    )

    return rows[0]
  })

  app.delete('/:id/members/me', authenticate, async (request, reply) => {
    const userId = request.user.sub
    const { id } = request.params

    await app.db.query(
      'DELETE FROM list_members WHERE list_id = $1 AND user_id = $2',
      [id, userId]
    )

    return reply.status(204).send()
  })

  app.get('/:id/sync', authenticate, async (request) => {
    const userId = request.user.sub
    const { id } = request.params
    const since = request.query.since ?? new Date(0).toISOString()

    const member = await app.db.query(
      'SELECT 1 FROM list_members WHERE list_id = $1 AND user_id = $2',
      [id, userId]
    )
    if (member.rowCount === 0) return { events: [] }

    const { rows } = await app.db.query(
      `SELECT se.*, u.display_name AS actor_name
       FROM sync_events se
       JOIN users u ON u.id = se.actor_id
       WHERE se.list_id = $1 AND se.created_at > $2
       ORDER BY se.created_at ASC`,
      [id, since]
    )

    return { events: rows }
  })

  app.post('/:id/sync/batch', authenticate, async (request, reply) => {
    const userId = request.user.sub
    const { id } = request.params

    const member = await app.db.query(
      'SELECT 1 FROM list_members WHERE list_id = $1 AND user_id = $2',
      [id, userId]
    )
    if (member.rowCount === 0) return reply.status(403).send({ error: 'Not a member' })

    const schema = z.array(z.object({
      itemId: z.string().uuid(),
      eventType: z.string(),
      payload: z.record(z.unknown()),
      clientUpdatedAt: z.string().datetime(),
    }))
    const ops = schema.parse(request.body)

    const conflicts = []

    await app.db.query('BEGIN')
    try {
      for (const op of ops) {
        const { rows: current } = await app.db.query(
          'SELECT updated_at FROM items WHERE id = $1',
          [op.itemId]
        )

        if (current.length > 0) {
          const serverTs = new Date(current[0].updated_at).getTime()
          const clientTs = new Date(op.clientUpdatedAt).getTime()
          if (serverTs > clientTs) {
            conflicts.push(op.itemId)
            continue
          }
        }

        if (op.eventType === 'item_updated') {
          const p = op.payload
          await app.db.query(
            `UPDATE items SET
               label = COALESCE($1, label),
               value = COALESCE($2::jsonb, value),
               completed_by = $3,
               completed_at = $4,
               sort_order = COALESCE($5, sort_order),
               updated_at = $6
             WHERE id = $7`,
            [
              p.label ?? null, p.value ? JSON.stringify(p.value) : null,
              p.completedBy ?? null, p.completedAt ?? null,
              p.sortOrder ?? null, op.clientUpdatedAt, op.itemId,
            ]
          )
        } else if (op.eventType === 'item_deleted') {
          await app.db.query(
            'UPDATE items SET deleted_at = $1 WHERE id = $2',
            [op.clientUpdatedAt, op.itemId]
          )
        }

        await app.db.query(
          `INSERT INTO sync_events (list_id, item_id, actor_id, event_type, payload)
           VALUES ($1, $2, $3, $4, $5)`,
          [id, op.itemId, userId, op.eventType, JSON.stringify(op.payload)]
        )
      }
      await app.db.query('COMMIT')
    } catch (err) {
      await app.db.query('ROLLBACK')
      throw err
    }

    const memberIds = await app.db.query(
      'SELECT user_id FROM list_members WHERE list_id = $1 AND user_id != $2',
      [id, userId]
    )
    if (memberIds.rows.length > 0 && app.notify) {
      const { rows: actorRows } = await app.db.query(
        'SELECT display_name FROM users WHERE id = $1', [userId]
      )
      await app.notify.sendPush(
        memberIds.rows.map((r) => r.user_id),
        'CheckPair',
        `${actorRows[0].display_name} actualizó la lista`,
        { listId: id }
      )
    }

    return { synced: ops.length - conflicts.length, conflicts }
  })
}
