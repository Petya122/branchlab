import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { BranchingModel, GitGraphState } from './validate.ts'

/** One row of the list: everything except the (large) graph itself. */
export interface LabSummary {
  id: string
  name: string
  model: BranchingModel
  commits: number
  createdAt: string
  updatedAt: string
}

export interface Lab extends LabSummary {
  state: GitGraphState
}

export interface StoredLab extends Lab {
  ownerHash: string
}

interface LabRow {
  id: string
  owner_hash: string
  name: string
  model: BranchingModel
  commit_count: number
  state_json: string
  created_at: string
  updated_at: string
}

const toSummary = (r: LabRow): LabSummary => ({
  id: r.id,
  name: r.name,
  model: r.model,
  commits: r.commit_count,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

/**
 * Opens (and if needed creates) the SQLite database. `:memory:` gives a
 * throwaway database for tests. In the container the file lives on the
 * `branchlab_data` volume, so labs survive restarts and deploys.
 */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS labs (
      id           TEXT PRIMARY KEY,
      owner_hash   TEXT NOT NULL,
      name         TEXT NOT NULL,
      model        TEXT NOT NULL,
      commit_count INTEGER NOT NULL,
      state_json   TEXT NOT NULL,
      created_at   TEXT NOT NULL,
      updated_at   TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS labs_by_owner ON labs (owner_hash, updated_at);
  `)
  return db
}

/** All SQL lives here; every query uses bound parameters (no string building). */
export function createLabStore(db: DatabaseSync) {
  const q = {
    ping: db.prepare('SELECT 1 AS ok'),
    list: db.prepare(
      'SELECT * FROM labs WHERE owner_hash = ? ORDER BY updated_at DESC, created_at DESC'
    ),
    count: db.prepare('SELECT COUNT(*) AS n FROM labs WHERE owner_hash = ?'),
    get: db.prepare('SELECT * FROM labs WHERE id = ?'),
    insert: db.prepare(
      `INSERT INTO labs (id, owner_hash, name, model, commit_count, state_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ),
    rename: db.prepare('UPDATE labs SET name = ?, updated_at = ? WHERE id = ?'),
    remove: db.prepare('DELETE FROM labs WHERE id = ?'),
  }

  return {
    ping: () => q.ping.get() !== undefined,

    list: (ownerHash: string): LabSummary[] => (q.list.all(ownerHash) as unknown as LabRow[]).map(toSummary),

    count: (ownerHash: string): number => (q.count.get(ownerHash) as { n: number }).n,

    get(id: string): StoredLab | undefined {
      const row = q.get.get(id) as LabRow | undefined
      if (!row) return undefined
      return { ...toSummary(row), ownerHash: row.owner_hash, state: JSON.parse(row.state_json) as GitGraphState }
    },

    insert(lab: { id: string; ownerHash: string; name: string; model: BranchingModel; state: GitGraphState }, now: string): LabSummary {
      q.insert.run(lab.id, lab.ownerHash, lab.name, lab.model, lab.state.commits.length, JSON.stringify(lab.state), now, now)
      return { id: lab.id, name: lab.name, model: lab.model, commits: lab.state.commits.length, createdAt: now, updatedAt: now }
    },

    rename(id: string, name: string, now: string): void {
      q.rename.run(name, now, id)
    },

    remove(id: string): void {
      q.remove.run(id)
    },
  }
}

export type LabStore = ReturnType<typeof createLabStore>
