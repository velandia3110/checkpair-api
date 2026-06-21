import fp from 'fastify-plugin'

const ONESIGNAL_API = 'https://onesignal.com/api/v1/notifications'

async function notificationsPlugin(app) {
  const appId = process.env.ONESIGNAL_APP_ID
  const restApiKey = process.env.ONESIGNAL_REST_API_KEY

  if (!appId || !restApiKey) {
    app.decorate('notify', null)
    app.log.warn('OneSignal not configured — push notifications disabled')
    return
  }

  async function sendPush(userIds, title, body, data = {}) {
    if (!userIds.length) return

    const response = await fetch(ONESIGNAL_API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Key ${restApiKey}`,
      },
      body: JSON.stringify({
        app_id: appId,
        // Targets users by their UUID (set as external_id in the Flutter SDK)
        include_aliases: { external_id: userIds },
        target_channel: 'push',
        headings: { en: title },
        contents: { en: body },
        data,
      }),
    })

    if (!response.ok) {
      const err = await response.text()
      app.log.warn({ err }, 'OneSignal push failed')
    }
  }

  app.decorate('notify', { sendPush })
}

export default fp(notificationsPlugin)
