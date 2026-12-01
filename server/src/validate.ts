/**
 * Input validation for the saved-labs API. Pure functions, no Express: every
 * rule here is unit-tested on its own (test/validate.test.ts).
 *
 * A saved lab is opened by OTHER visitors through its share link, so the state
 * is checked strictly and rebuilt from known fields only: a broken or hostile
 * lab must never reach someone else's browser.
 */

export const BRANCHING_MODELS = ['gitflow', 'trunk-based', 'github-flow'] as const
export type BranchingModel = (typeof BRANCHING_MODELS)[number]

export const LIMITS = {
  nameMax: 60,
  commitsMax: 300,
  branchesMax: 30,
  labsPerOwner: 50,
  /** Request body limit; a 300-commit lab is roughly 60 kB of JSON. */
  bodyBytes: 100 * 1024,
  textMax: 500,
  idMax: 64,
} as const

export interface Commit {
  id: string
  hash: string
  message: string
  parents: string[]
  branch: string
  timestamp: number
  author: string
  tag?: string
  isMerge?: boolean
}

export interface Branch {
  name: string
  targetCommitId: string
  color: string
  isProtected?: boolean
  isDefault?: boolean
  description?: string
}

export interface GitGraphState {
  commits: Commit[]
  branches: Record<string, Branch>
  activeBranch: string
  headCommitId: string
  model: BranchingModel
}

export interface LabInput {
  name: string
  model: BranchingModel
  state: GitGraphState
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

const ok = <T>(value: T): Result<T> => ({ ok: true, value })
const fail = <T>(error: string): Result<T> => ({ ok: false, error })

/** Raised inside the state parser; turned into a 400 message by validateLab. */
class InvalidState extends Error {}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The token the browser generates once with crypto.randomUUID(). */
export const isOwnerToken = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)

/** Lab ids are 10 random base62 characters (see newLabId in app.ts). */
export const isLabId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9]{10}$/.test(v)

export function validateName(input: unknown): Result<string> {
  if (typeof input !== 'string') return fail('Name is required.')
  const name = input.trim()
  if (name.length === 0) return fail('Name is required.')
  if (name.length > LIMITS.nameMax) return fail(`Name can be at most ${LIMITS.nameMax} characters.`)
  return ok(name)
}

function text(v: unknown, field: string, max: number = LIMITS.textMax): string {
  if (typeof v !== 'string' || v.length === 0 || v.length > max) {
    throw new InvalidState(`${field} must be a text of 1-${max} characters.`)
  }
  return v
}

function optionalText(v: unknown, field: string): string | undefined {
  return v === undefined ? undefined : text(v, field)
}

function optionalFlag(v: unknown, field: string): boolean | undefined {
  if (v === undefined) return undefined
  if (typeof v !== 'boolean') throw new InvalidState(`${field} must be true or false.`)
  return v
}

/** Drops undefined keys so the stored JSON only has real fields. */
const compact = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

function parseCommit(raw: unknown, i: number): Commit {
  if (!isRecord(raw)) throw new InvalidState(`commits[${i}] must be an object.`)
  const at = `commits[${i}]`
  if (!Array.isArray(raw.parents) || raw.parents.length > 2) {
    throw new InvalidState(`${at}.parents must be a list of at most 2 commit ids.`)
  }
  if (typeof raw.timestamp !== 'number' || !Number.isFinite(raw.timestamp)) {
    throw new InvalidState(`${at}.timestamp must be a number.`)
  }
  return compact({
    id: text(raw.id, `${at}.id`, LIMITS.idMax),
    hash: text(raw.hash, `${at}.hash`, LIMITS.idMax),
    message: text(raw.message, `${at}.message`),
    parents: raw.parents.map((p, j) => text(p, `${at}.parents[${j}]`, LIMITS.idMax)),
    branch: text(raw.branch, `${at}.branch`, 100),
    timestamp: raw.timestamp,
    author: text(raw.author, `${at}.author`, 100),
    tag: optionalText(raw.tag, `${at}.tag`),
    isMerge: optionalFlag(raw.isMerge, `${at}.isMerge`),
  })
}

function parseBranch(key: string, raw: unknown): Branch {
  if (!isRecord(raw)) throw new InvalidState(`branches.${key} must be an object.`)
  const at = `branches.${key}`
  if (raw.name !== key) throw new InvalidState(`${at}.name must match its key.`)
  // Same characters the lab itself allows (validateBranchName in src/utils/gitEngine.ts)
  if (!/^[A-Za-z0-9._/-]{1,100}$/.test(key)) throw new InvalidState(`${at} is not a valid branch name.`)
  const color = text(raw.color, `${at}.color`, 32)
  // Colors are drawn into the SVG graph: only hex colors are accepted
  if (!/^#[0-9a-fA-F]{3,8}$/.test(color)) throw new InvalidState(`${at}.color must be a hex color.`)
  return compact({
    name: text(raw.name, `${at}.name`, 100),
    targetCommitId: text(raw.targetCommitId, `${at}.targetCommitId`, LIMITS.idMax),
    color,
    isProtected: optionalFlag(raw.isProtected, `${at}.isProtected`),
    isDefault: optionalFlag(raw.isDefault, `${at}.isDefault`),
    description: optionalText(raw.description, `${at}.description`),
  })
}

/** Rebuilds the state from known fields and checks that every reference points to something real. */
function parseState(raw: unknown, model: BranchingModel): GitGraphState {
  if (!isRecord(raw)) throw new InvalidState('state must be an object.')
  if (raw.model !== model) throw new InvalidState('state.model must match model.')

  if (!Array.isArray(raw.commits) || raw.commits.length === 0 || raw.commits.length > LIMITS.commitsMax) {
    throw new InvalidState(`state.commits must have 1-${LIMITS.commitsMax} commits.`)
  }
  const commits = raw.commits.map(parseCommit)
  const ids = new Set(commits.map((c) => c.id))
  if (ids.size !== commits.length) throw new InvalidState('Commit ids must be unique.')
  for (const c of commits) {
    if (c.parents.some((p) => !ids.has(p))) throw new InvalidState(`Commit ${c.id} has an unknown parent.`)
  }

  if (!isRecord(raw.branches)) throw new InvalidState('state.branches must be an object.')
  const entries = Object.entries(raw.branches)
  if (entries.length === 0 || entries.length > LIMITS.branchesMax) {
    throw new InvalidState(`state.branches must have 1-${LIMITS.branchesMax} branches.`)
  }
  const parsed = entries.map(([key, value]) => {
    const branch = parseBranch(key, value)
    if (!ids.has(branch.targetCommitId)) throw new InvalidState(`Branch ${key} points to an unknown commit.`)
    return [key, branch] as const
  })
  // fromEntries defines own properties, so a branch called "__proto__" stays a plain key
  const branches: Record<string, Branch> = Object.fromEntries(parsed)

  const activeBranch = text(raw.activeBranch, 'state.activeBranch', 100)
  if (!Object.hasOwn(branches, activeBranch)) throw new InvalidState('state.activeBranch must be one of the branches.')
  const headCommitId = text(raw.headCommitId, 'state.headCommitId', LIMITS.idMax)
  if (!ids.has(headCommitId)) throw new InvalidState('state.headCommitId must be one of the commits.')

  return { commits, branches, activeBranch, headCommitId, model }
}

/** Validates the body of POST /api/labs. */
export function validateLab(body: unknown): Result<LabInput> {
  if (!isRecord(body)) return fail('Request body must be a JSON object.')
  const name = validateName(body.name)
  if (!name.ok) return name
  if (!BRANCHING_MODELS.includes(body.model as BranchingModel)) {
    return fail(`model must be one of: ${BRANCHING_MODELS.join(', ')}.`)
  }
  const model = body.model as BranchingModel
  try {
    return ok({ name: name.value, model, state: parseState(body.state, model) })
  } catch (err) {
    if (err instanceof InvalidState) return fail(err.message)
    throw err
  }
}
