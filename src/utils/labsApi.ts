import type { BranchingModel, GitGraphState } from '../types/git'

/**
 * Client of the BranchLab API (server/). The browser calls the same origin
 * (/api/...): nginx forwards it to the API container, so there is no CORS and
 * no API address to configure.
 */

export interface LabSummary {
  id: string
  name: string
  model: BranchingModel
  commits: number
  createdAt: string
  updatedAt: string
}

export interface SavedLab extends LabSummary {
  state: GitGraphState
}

const OWNER_KEY = 'branchlab_owner_v1'
/** Shown when the API can't be reached at all (container down, offline...). */
export const API_UNAVAILABLE = 'Saved labs are unavailable right now. The lab itself still works; try again later.'

/** Raised for every failed call; `message` is always safe to show to the user. */
export class LabsApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let memoryToken: string | undefined

/**
 * Anonymous identity of this browser: a random UUID created once and kept in
 * localStorage. No account, no personal data; whoever holds it may rename and
 * delete the labs it saved.
 */
export function getOwnerToken(): string {
  try {
    const existing = localStorage.getItem(OWNER_KEY)
    if (existing) return existing
    const token = crypto.randomUUID()
    localStorage.setItem(OWNER_KEY, token)
    return token
  } catch {
    // Storage blocked (private mode): labs work for this page view only
    return (memoryToken ??= crypto.randomUUID())
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        'X-Owner-Token': getOwnerToken(),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new LabsApiError(0, API_UNAVAILABLE)
  }
  if (res.status === 204) return undefined as T
  // A 502/504 from nginx is HTML, not JSON: the API container is down
  const data = (await res.json().catch(() => null)) as { error?: string } | null
  if (!res.ok) {
    const message = res.status >= 500 || !data?.error ? API_UNAVAILABLE : data.error
    throw new LabsApiError(res.status, message)
  }
  return data as T
}

export const labsApi = {
  list: () => call<{ labs: LabSummary[] }>('GET', '/labs').then((r) => r.labs),
  get: (id: string) => call<SavedLab>('GET', `/labs/${encodeURIComponent(id)}`),
  save: (name: string, state: GitGraphState) =>
    call<LabSummary>('POST', '/labs', { name, model: state.model, state }),
  rename: (id: string, name: string) => call<LabSummary>('PATCH', `/labs/${encodeURIComponent(id)}`, { name }),
  remove: (id: string) => call<void>('DELETE', `/labs/${encodeURIComponent(id)}`),
}

/** The link that opens a saved lab for anyone: https://branchlab.tech/?lab=<id> */
export const shareLinkFor = (id: string) => `${window.location.origin}/?lab=${encodeURIComponent(id)}`

/** Reads a lab id from the current URL (?lab=...), if there is one. */
export function labIdFromUrl(search: string = window.location.search): string | null {
  const id = new URLSearchParams(search).get('lab')
  return id && /^[A-Za-z0-9]{10}$/.test(id) ? id : null
}
