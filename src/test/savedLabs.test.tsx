import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from '../App'
import { API_UNAVAILABLE, labIdFromUrl } from '../utils/labsApi'

vi.mock('../utils/celebrate', () => ({ celebrate: vi.fn() })) // jsdom has no canvas

/**
 * WHY: the Saved labs dialog is the frontend half of the CRUD feature. These
 * tests run the real App against a small in-memory stand-in of the API (the
 * real API has its own tests in server/test). They check what a visitor
 * relies on: saving and reopening gives back the same graph, a share link
 * works for another browser, and a broken backend never breaks the lab.
 */

interface StoredLab {
  id: string
  owner: string
  name: string
  model: string
  state: { commits: unknown[] }
  createdAt: string
  updatedAt: string
}

/** Same routes and status codes as server/src/app.ts, kept in memory. */
function fakeApi() {
  const labs = new Map<string, StoredLab>()
  let next = 1
  const json = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  const summary = ({ owner: _o, state, ...rest }: StoredLab) => ({ ...rest, commits: state.commits.length })

  return vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = String(input)
    const method = init.method ?? 'GET'
    const owner = new Headers(init.headers).get('X-Owner-Token') ?? ''
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    const id = path.match(/^\/api\/labs\/(\w+)$/)?.[1]
    const lab = id ? labs.get(id) : undefined

    if (path === '/api/labs' && method === 'GET') return json(200, { labs: [...labs.values()].filter((l) => l.owner === owner).reverse().map(summary) })
    if (path === '/api/labs' && method === 'POST') {
      const now = new Date().toISOString()
      const created = { id: `lab${String(next++).padStart(7, '0')}`, owner, ...body, createdAt: now, updatedAt: now }
      labs.set(created.id, created)
      return json(201, summary(created))
    }
    if (!lab) return json(404, { error: 'Lab not found.' })
    if (method === 'GET') return json(200, { ...summary(lab), state: lab.state })
    if (lab.owner !== owner) return json(403, { error: 'This lab belongs to someone else.' })
    if (method === 'PATCH') {
      lab.name = body.name
      return json(200, summary(lab))
    }
    labs.delete(lab.id)
    return json(204)
  })
}

const graphHeader = () => screen.getByText(/commits • active:/i).textContent ?? ''

function runCommand(cmd: string) {
  const input = screen.getByRole('textbox', { name: 'Terminal command' })
  fireEvent.change(input, { target: { value: cmd } })
  fireEvent.submit(input.closest('form')!)
}

function renderLab() {
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: /^interactive lab$/i }))
}

async function openSavedLabs() {
  fireEvent.click(screen.getByRole('button', { name: 'Open Saved Labs' }))
  return screen.findByRole('dialog', { name: 'Saved Labs' })
}

async function saveLab(dialog: HTMLElement, name: string) {
  fireEvent.change(within(dialog).getByLabelText(/save the current lab/i), { target: { value: name } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save Lab' }))
  await within(dialog).findByText(`Saved "${name}".`)
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('branchlab_tutorial_seen', 'true')
  window.history.replaceState(null, '', '/')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Saved labs', () => {
  it('a saved lab opens in ANOTHER browser through its share link, with the same graph', async () => {
    vi.stubGlobal('fetch', fakeApi())
    renderLab()
    runCommand('git checkout -b feature/share-me')
    runCommand('git commit -m "feat: shared work"')
    const savedGraph = graphHeader() // e.g. "6 commits • active: feature/share-me"

    const dialog = await openSavedLabs()
    await saveLab(dialog, 'Share drill')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy link to Share drill' }))
    const link = (await within(dialog).findByText(/\/\?lab=/)).textContent!.match(/\S+\?lab=\w+/)![0]

    // Another visitor: new browser identity, opens the link on a fresh page
    act(() => document.body.replaceChildren())
    localStorage.clear()
    localStorage.setItem('branchlab_tutorial_seen', 'true')
    window.history.replaceState(null, '', new URL(link).search)
    render(<App />)

    await waitFor(() => expect(graphHeader()).toBe(savedGraph))
    expect(screen.getByText(/Loaded saved lab/)).toBeInTheDocument()
    // ?lab= is removed, so a reload does not throw away new work
    expect(window.location.search).toBe('')
    // ...and the stranger does not see it in their own list
    const theirDialog = await openSavedLabs()
    expect(await within(theirDialog).findByText('No saved labs yet.')).toBeInTheDocument()
  })

  it('rename and delete (delete asks once more before it happens)', async () => {
    vi.stubGlobal('fetch', fakeApi())
    renderLab()
    const dialog = await openSavedLabs()
    await saveLab(dialog, 'Draft')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename Draft' }))
    fireEvent.change(within(dialog).getByLabelText('New name for Draft'), { target: { value: 'Final' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await within(dialog).findByText('Renamed to "Final".')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete Final' }))
    expect(within(dialog).getByText('Final')).toBeInTheDocument() // not yet
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm deleting Final' }))
    await within(dialog).findByText('No saved labs yet.')
  })

  it.each([
    ['the API container is down (nginx answers 502 with HTML)', () => new Response('<html>502 Bad Gateway</html>', { status: 502 })],
    ['the network fails', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('when %s, it explains it and the lab keeps working', async (_case, response) => {
    vi.stubGlobal('fetch', vi.fn(response))
    renderLab()
    const before = parseInt(graphHeader(), 10)

    const dialog = await openSavedLabs()
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(API_UNAVAILABLE)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))

    runCommand('git commit -m "still works"')
    expect(parseInt(graphHeader(), 10)).toBe(before + 1)
  })

  it('shows the API reason when it refuses a request', async () => {
    const api = fakeApi()
    api.mockImplementationOnce(async () => Response.json({ labs: [] })) // list
    api.mockImplementationOnce(async () =>
      Response.json({ error: 'You can keep at most 50 saved labs. Delete one first.' }, { status: 409 })
    )
    vi.stubGlobal('fetch', api)
    renderLab()
    const dialog = await openSavedLabs()
    fireEvent.change(within(dialog).getByLabelText(/save the current lab/i), { target: { value: 'one more' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Lab' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('at most 50 saved labs')
  })

  it('a share link to a deleted lab says so in the terminal and opens the normal lab', async () => {
    vi.stubGlobal('fetch', fakeApi())
    window.history.replaceState(null, '', '/?lab=gone000000')
    render(<App />)
    expect(await screen.findByText(/Could not open the shared lab: Lab not found/)).toBeInTheDocument()
    expect(graphHeader()).toMatch(/commits • active:/)
  })
})

describe('share link parsing', () => {
  it.each([
    ['?lab=aZ09aZ09aZ', 'aZ09aZ09aZ'],
    ['?lab=short', null],
    ['?lab=../../etc/x', null],
    ['', null],
  ])('%j -> %j', (search, id) => {
    expect(labIdFromUrl(search)).toBe(id)
  })
})
