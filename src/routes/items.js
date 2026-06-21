import { z } from 'zod'

const createSchema = z.object({
  listId: z.string().uuid(),
  type: z.enum(['task', 'text', 'number', 'date']),
  label: z.string().min(1).max(120),
  value: z.unknown().optional(),
  sortOrder: z.number().int().optional(),
})

const updateSchema = z.object({
  label: z.string().min(1).max(120).optional(),
  value: z.unknown().optional(),
  completedBy: z.string().uuid().nullable().optional(),
  completedAt: z.string().datetime().nullable().optional(),
  sortOrder: z.number().int().optional(),
})

export default async function itemRoutes(app) {
  const authenticate = { onRequest: [app.authenticate] }

  app.get('/list/:listId', authenticate, async (request, reply) => {
    const userId = request.user.sub
    const { listId } = request.params

    const member = await app.db.query(
      'SELECT 1 FROM list_members WHERE list_id = $1 AND user_id = $2',
      [listId, userId]
    )
    if (member.rowCount === 0) return reply.status(403).send({ error: 'Not a member' })

    const { rows } = await app.db.query(
      `SELECT i.*,
         cb.display_name AS completed_by_name,
         cr.display_name AS created_by_name
       FROM items i
       LEFT JOIN users cb ON cb.id = i.completed_by
       LEFT JOIN users cr ON cr.id = i.created_by
       WHERE i.list_id = $1 AND i.deleted_at IS NULL
       ORDER BY i.sort_order ASC, i.created_at ASC`,
      [listId]
    )
    return rows
  })

  app.post('/', authenticate, async (request, reply) => {
    const body = createSchema.parse(request.body)
    const userId = request.user.sub

    const member = await app.db.query(
      'SELECT 1 FROM list_members WHERE list_id = $1 AND user_id = $2',
      [body.listId, userId]
    )
    if (member.rowCount === 0) return reply.status(403).send({ error: 'Not a member' })

    const { rows } = await app.db.query(
      `INSERT INTO items (list_id, type, label, value, sort_order, created_by)
       VALUES ($1, $2, $3, $4, COALESCE($5, (SELECT COUNT(*) FROM items WHERE list_id = $1 AND deleted_at IS NULL)), $6)
       RETURNING *`,
      [body.listId, body.type, body.label, body.value ? JSON.stringify(body.value) : null, body.sortOrder ?? null, userId]
    )

    await app.db.query(
      `INSERT INTO sync_events (list_id, item_id, actor_id, event_type, payload)
       VALUES ($1, $2, $3, 'item_created', $4)`,
      [body.listId, rows[0].id, userId, JSON.stringify(rows[0])]
    )

    const memberIds = await app.db.query(
      'SELECT user_id FROM list_members WHERE list_id = $1 AND user_id != $2',
      [body.listId, userId]
    )
    if (memberIds.rows.length > 0 && app.notify) {
      const { rows: actor } = await app.db.query(
        'SELECT display_name FROM users WHERE id = $1', [userId]
      )
      await app.notify.sendPush(
        memberIds.rows.map((r) => r.user_id),
        'CheckPair',
        `${actor[0].display_name} agregó un ítem`,
        { listId: body.listId, itemId: rows[0].id }
      )
    }

    return reply.status(201).send(rows[0])
  })

  app.put('/:id', authenticate, async (request, reply) => {
    const body = updateSchema.parse(request.body)
    const userId = request.user.sub
    const { id } = request.params

    const { rows: current } = await app.db.query(
      `SELECT i.list_id FROM items i
       JOIN list_members lm ON lm.list_id = i.list_id AND lm.user_id = $2
       WHERE i.id = $1 AND i.deleted_at IS NULL`,
      [id, userId]
    )
    if (current.length === 0) return reply.status(403).send({ error: 'Not found or not a member' })

    const fields = []
    const values = []
    let idx = 1

    if (body.label !== undefined) { fields.push(`label = $${idx++}`); values.push(body.label) }
    if (body.value !== undefined) { fields.push(`value = $${idx++}::jsonb`); values.push(JSON.stringify(body.value)) }
    if (body.completedBy !== undefined) { fields.push(`completed_by = $${idx++}`); values.push(body.completedBy) }
    if (body.completedAt !== undefined) { fields.push(`completed_at = $${idx++}`); values.push(body.completedAt) }
    if (body.sortOrder !== undefined) { fields.push(`sort_order = $${idx++}`); values.push(body.sortOrder) }

    if (fields.length === 0) return reply.status(204).send()

    values.push(id)
    const { rows } = await app.db.query(
      `UPDATE items SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
      values
    )

    const listId = current[0].list_id
    await app.db.query(
      `INSERT INTO sync_events (list_id, item_id, actor_id, event_type, payload)
       VALUES ($1, $2, $3, 'item_updated', $4)`,
      [listId, id, userId, JSON.stringify(body)]
    )

    const memberIds = await app.db.query(
      'SELECT user_id FROM list_members WHERE list_id = $1 AND user_id != $2',
      [listId, userId]
    )
    if (memberIds.rows.length > 0 && app.notify) {
      const { rows: actor } = await app.db.query(
        'SELECT display_name FROM users WHERE id = $1', [userId]
      )
      await app.notify.sendPush(
        memberIds.rows.map((r) => r.user_id),
        'CheckPair',
        `${actor[0].display_name} actualizó un ítem`,
        { listId, itemId: id }
      )
    }

    return rows[0]
  })

  app.delete('/:id', authenticate, async (request, reply) => {
    const userId = request.user.sub
    const { id } = request.params

    const { rows } = await app.db.query(
      `UPDATE items SET deleted_at = NOW()
       FROM list_members lm
       WHERE items.id = $1
         AND items.list_id = lm.list_id
         AND lm.user_id = $2
         AND items.deleted_at IS NULL
       RETURNING items.list_id`,
      [id, userId]
    )
    if (rows.length === 0) return reply.status(404).send({ error: 'Not found' })

    await app.db.query(
      `INSERT INTO sync_events (list_id, item_id, actor_id, event_type, payload)
       VALUES ($1, $2, $3, 'item_deleted', '{}')`,
      [rows[0].list_id, id, userId]
    )

    return reply.status(204).send()
  })
}
