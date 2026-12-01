import { createHash, randomInt } from 'node:crypto'
import express, { type ErrorRequestHandler, type RequestHandler, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import type { LabStore, StoredLab } from './db.ts'
import { LIMITS, isLabId, isOwnerToken, validateLab, validateName } from './validate.ts'

export interface AppOptions {
  store: LabStore
  /** Saves/renames/deletes allowed per client IP per minute. */
  writesPerMinute?: number
  /**
   * How many proxies sit in front of the API: Caddy -> nginx -> API = 2.
   * Express then takes the visitor's IP from X-Forwarded-For for rate limiting.
   */
  trustProxyHops?: number
  now?: () => Date
}

const BASE62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/** 10 random base62 characters (~59 bits): share links can't be guessed. */
export function newLabId(): string {
  let id = ''
  for (let i = 0; i < 10; i++) id += BASE62[randomInt(BASE62.length)]
  return id
}

/** Only a hash of the browser's token is stored, never the token itself. */
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

const sendError = (res: Response, status: number, error: string) => res.status(status).json({ error })

/** The anonymous owner of a lab is whoever holds the browser token that created it. */
const requireOwner: RequestHandler = (req, res, next) => {
  const token = req.get('X-Owner-Token')
  if (!isOwnerToken(token)) return void sendError(res, 401, 'Missing or invalid X-Owner-Token header.')
  res.locals.ownerHash = hashToken(token)
  next()
}

/**
 * Finds the lab in :id and checks that the caller owns it.
 * Order: unknown id -> 404, someone else's lab -> 403.
 */
function ownedLab(store: LabStore, id: unknown, res: Response): StoredLab | undefined {
  const lab = isLabId(id) ? store.get(id) : undefined
  if (!lab) return void sendError(res, 404, 'Lab not found.')
  if (lab.ownerHash !== res.locals.ownerHash) return void sendError(res, 403, 'This lab belongs to someone else.')
  return lab
}

export function createApp({ store, writesPerMinute = 30, trustProxyHops = 2, now = () => new Date() }: AppOptions) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', trustProxyHops)

  const writeLimit = rateLimit({
    windowMs: 60_000,
    limit: writesPerMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many changes in a short time. Try again in a minute.' },
  })

  const api = express.Router()
  // API answers are personal and change often: never cache them
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  api.use(express.json({ limit: LIMITS.bodyBytes }))

  // Used by the Docker HEALTHCHECK and the deploy smoke test
  api.get('/health', (_req, res) => {
    res.json({ status: store.ping() ? 'ok' : 'error' })
  })

  // READ (list): the caller's own labs, newest first
  api.get('/labs', requireOwner, (_req, res) => {
    res.json({ labs: store.list(res.locals.ownerHash) })
  })

  // CREATE
  api.post('/labs', writeLimit, requireOwner, (req, res) => {
    const input = validateLab(req.body)
    if (!input.ok) return void sendError(res, 400, input.error)
    const ownerHash: string = res.locals.ownerHash
    if (store.count(ownerHash) >= LIMITS.labsPerOwner) {
      return void sendError(res, 409, `You can keep at most ${LIMITS.labsPerOwner} saved labs. Delete one first.`)
    }
    const summary = store.insert({ id: newLabId(), ownerHash, ...input.value }, now().toISOString())
    res.status(201).location(`/api/labs/${summary.id}`).json(summary)
  })

  // READ (one): public, so a share link works for anyone who has it
  api.get('/labs/:id', (req, res) => {
    const lab = isLabId(req.params.id) ? store.get(req.params.id) : undefined
    if (!lab) return void sendError(res, 404, 'Lab not found.')
    const { ownerHash: _owner, ...publicLab } = lab
    res.json(publicLab)
  })

  // UPDATE (rename)
  api.patch('/labs/:id', writeLimit, requireOwner, (req, res) => {
    const name = validateName(req.body?.name)
    if (!name.ok) return void sendError(res, 400, name.error)
    const lab = ownedLab(store, req.params.id, res)
    if (!lab) return
    const updatedAt = now().toISOString()
    store.rename(lab.id, name.value, updatedAt)
    const { ownerHash: _owner, state: _state, ...summary } = lab
    res.json({ ...summary, name: name.value, updatedAt })
  })

  // DELETE
  api.delete('/labs/:id', writeLimit, requireOwner, (req, res) => {
    const lab = ownedLab(store, req.params.id, res)
    if (!lab) return
    store.remove(lab.id)
    res.status(204).end()
  })

  app.use('/api', api)
  app.use((_req, res) => sendError(res, 404, 'Not found.'))

  // Body-parser errors (too large, broken JSON) carry their own 4xx status;
  // anything else is a bug: log it, but never send the stack trace to the client.
  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 500 ? err.status : 500
    if (status === 500) console.error(err)
    const message =
      err?.type === 'entity.too.large'
        ? `The lab is too large (max ${LIMITS.bodyBytes / 1024} kB).`
        : err?.type === 'entity.parse.failed'
          ? 'Request body is not valid JSON.'
          : status === 500
            ? 'Internal server error.'
            : 'Bad request.'
    sendError(res, status, message)
  }
  app.use(onError)

  return app
}
