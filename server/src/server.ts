import { createApp } from './app.ts'
import { createLabStore, openDatabase } from './db.ts'

/**
 * Entry point. Configuration comes from environment variables (12-factor):
 *   PORT              default 3000
 *   DB_PATH           default ./data/labs.db (the container sets /data/labs.db)
 *   TRUST_PROXY_HOPS  default 2 (Caddy -> nginx -> API)
 */
const port = Number(process.env.PORT ?? 3000)
const dbPath = process.env.DB_PATH ?? './data/labs.db'
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 2)

const db = openDatabase(dbPath)
const app = createApp({ store: createLabStore(db), trustProxyHops })

const server = app.listen(port, () => {
  console.log(`BranchLab API listening on :${port} (database: ${dbPath})`)
})

// docker stop sends SIGTERM: finish open requests, then close the database cleanly
function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`)
  server.close(() => {
    db.close()
    process.exit(0)
  })
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
