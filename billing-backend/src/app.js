import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { env } from './config/env.js'
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js'
import routes from './routes/index.js'

export const API_PREFIX = '/api/v1'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY)
  app.set('query parser', 'simple')
  app.use(helmet())
  if (env.CORS_ORIGINS.length) {
    app.use(
      cors({
        origin: env.CORS_ORIGINS,
        credentials: true,
        methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
        exposedHeaders: ['Idempotent-Replay'],
      }),
    )
  }
  app.use(express.json({ limit: '1mb' }))

  app.get('/health', (_req, res) => res.json({ status: 'ok', demo: env.DEMO_MODE }))
  app.use(API_PREFIX, routes)

  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}
