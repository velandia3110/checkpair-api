import Fastify from 'fastify'
import cors from '@fastify/cors'
import jwt from '@fastify/jwt'
import websocket from '@fastify/websocket'

import dbPlugin from './plugins/db.js'
import notificationsPlugin from './plugins/notifications.js'
import authPlugin from './plugins/auth.js'
import authRoutes from './routes/auth.js'
import listRoutes from './routes/lists.js'
import itemRoutes from './routes/items.js'
import inviteRoutes from './routes/invites.js'

const app = Fastify({
  logger: process.env.NODE_ENV !== 'test',
})

await app.register(cors, {
  origin: true,
})

await app.register(jwt, {
  secret: process.env.JWT_SECRET,
})

await app.register(websocket)
await app.register(dbPlugin)
await app.register(notificationsPlugin)
await app.register(authPlugin)

app.get('/health', async () => ({ status: 'ok', ts: new Date().toISOString() }))

await app.register(authRoutes, { prefix: '/auth' })
await app.register(listRoutes, { prefix: '/lists' })
await app.register(itemRoutes, { prefix: '/items' })
await app.register(inviteRoutes, { prefix: '/invites' })

const port = Number(process.env.PORT) || 3000
await app.listen({ port, host: '0.0.0.0' })
