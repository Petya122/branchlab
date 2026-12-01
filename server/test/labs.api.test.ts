import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.ts'
import { createLabStore, openDatabase } from '../src/db.ts'
import { LIMITS } from '../src/validate.ts'
import { newOwner, sampleLab, sampleState } from './fixtures.ts'

/**
 * HTTP-level tests of the saved-labs API: real Express app, real SQLite
 * (in memory), no mocks. They describe what a visitor can and cannot do.
 */

let app: ReturnType<typeof createApp>
let me: string

beforeEach(() => {
  app = createApp({ store: createLabStore(openDatabase(':memory:')), writesPerMinute: 1000 })
  me = newOwner()
})

const as = (owner: string) => ({ 'X-Owner-Token': owner })
const save = (owner: string, body: object = sampleLab()) => request(app).post('/api/labs').set(as(owner)).send(body)

describe('the CRUD journey of one visitor', () => {
  it('save -> list -> open -> rename -> delete -> gone', async () => {
    // CREATE
    const created = await save(me, sampleLab('  Release practice  '))
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ name: 'Release practice', model: 'github-flow', commits: 2 })
    expect(created.headers.location).toBe(`/api/labs/${created.body.id}`)
    const id: string = created.body.id

    // READ list
    const list = await request(app).get('/api/labs').set(as(me))
    expect(list.status).toBe(200)
    expect(list.body.labs.map((l: { id: string }) => l.id)).toEqual([id])

    // READ one: the exact graph comes back
    const opened = await request(app).get(`/api/labs/${id}`)
    expect(opened.status).toBe(200)
    expect(opened.body.state).toEqual(sampleState())
    expect(opened.body).not.toHaveProperty('ownerHash')

    // UPDATE
    const renamed = await request(app).patch(`/api/labs/${id}`).set(as(me)).send({ name: 'Hotfix drill' })
    expect(renamed.status).toBe(200)
    expect(renamed.body.name).toBe('Hotfix drill')
    expect((await request(app).get(`/api/labs/${id}`)).body.name).toBe('Hotfix drill')

    // DELETE
    expect((await request(app).delete(`/api/labs/${id}`).set(as(me))).status).toBe(204)
    expect((await request(app).get(`/api/labs/${id}`)).status).toBe(404)
    expect((await request(app).get('/api/labs').set(as(me))).body.labs).toEqual([])
  })

  it('lists the most recently changed lab first', async () => {
    let clock = Date.parse('2026-12-01T10:00:00Z')
    app = createApp({ store: createLabStore(openDatabase(':memory:')), now: () => new Date(clock++) })
    const first = (await save(me, sampleLab('first'))).body.id
    await save(me, sampleLab('second'))
    await request(app).patch(`/api/labs/${first}`).set(as(me)).send({ name: 'first, renamed' })

    const names = (await request(app).get('/api/labs').set(as(me))).body.labs.map((l: { name: string }) => l.name)
    expect(names).toEqual(['first, renamed', 'second'])
  })
})

describe('labs belong to the browser that saved them', () => {
  it('another visitor can open the share link but cannot see, rename or delete the lab', async () => {
    const id = (await save(me)).body.id
    const stranger = newOwner()

    expect((await request(app).get(`/api/labs/${id}`)).status).toBe(200)
    expect((await request(app).get('/api/labs').set(as(stranger))).body.labs).toEqual([])
    expect((await request(app).patch(`/api/labs/${id}`).set(as(stranger)).send({ name: 'mine now' })).status).toBe(403)
    expect((await request(app).delete(`/api/labs/${id}`).set(as(stranger))).status).toBe(403)
    // ...and the lab is untouched
    expect((await request(app).get(`/api/labs/${id}`)).body.name).toBe('My lab')
  })

  it.each([
    ['no token', undefined],
    ['a made-up token', 'let-me-in'],
  ])('rejects writes and the list with %s (401)', async (_case, token) => {
    const headers = token ? { 'X-Owner-Token': token } : {}
    expect((await request(app).get('/api/labs').set(headers)).status).toBe(401)
    expect((await request(app).post('/api/labs').set(headers).send(sampleLab())).status).toBe(401)
  })

  it('answers 404 for an unknown or malformed lab id', async () => {
    expect((await request(app).get('/api/labs/AAAAAAAAAA')).status).toBe(404)
    expect((await request(app).get('/api/labs/../../etc')).status).toBe(404)
    expect((await request(app).delete('/api/labs/AAAAAAAAAA').set(as(me))).status).toBe(404)
    expect((await request(app).patch('/api/labs/x').set(as(me)).send({ name: 'n' })).status).toBe(404)
  })
})

describe('boundaries', () => {
  // Equivalence classes of the name: empty | 1..60 | 61+
  it.each([
    ['', 400],
    ['   ', 400],
    ['a', 201],
    ['x'.repeat(LIMITS.nameMax), 201],
    ['x'.repeat(LIMITS.nameMax + 1), 400],
  ])('name of length %#: %s -> %i', async (name, status) => {
    expect((await save(me, sampleLab(name))).status).toBe(status)
  })

  it(`keeps at most ${LIMITS.labsPerOwner} labs per browser (the next one is 409)`, async () => {
    for (let i = 1; i <= LIMITS.labsPerOwner; i++) expect((await save(me, sampleLab(`lab ${i}`))).status).toBe(201)
    const over = await save(me, sampleLab('one too many'))
    expect(over.status).toBe(409)
    expect(over.body.error).toMatch(/at most 50/)
    // the limit is per browser, not global
    expect((await save(newOwner())).status).toBe(201)
  })

  it('rejects a body over 100 kB with 413', async () => {
    const lab = sampleLab()
    lab.state.commits[0].message = 'x'.repeat(LIMITS.bodyBytes)
    const res = await save(me, lab)
    expect(res.status).toBe(413)
    expect(res.body.error).toMatch(/too large/)
  })

  it('rejects broken JSON with 400 and a JSON error, without a stack trace', async () => {
    const res = await request(app).post('/api/labs').set(as(me)).set('Content-Type', 'application/json').send('{"name":')
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error: 'Request body is not valid JSON.' })
  })

  it('rejects a lab whose graph is broken (400), so nobody opens a broken share link', async () => {
    const lab = sampleLab()
    lab.state.headCommitId = 'c99'
    const res = await save(me, lab)
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/headCommitId/)
  })
})

describe('protection and plumbing', () => {
  it('rate-limits writes per visitor (429), but reading still works', async () => {
    app = createApp({ store: createLabStore(openDatabase(':memory:')), writesPerMinute: 3 })
    for (let i = 0; i < 3; i++) expect((await save(me)).status).toBe(201)
    const limited = await save(me)
    expect(limited.status).toBe(429)
    expect(limited.body.error).toMatch(/Too many/)
    expect((await request(app).get('/api/labs').set(as(me))).status).toBe(200)
  })

  it('health check reports ok, responses are never cached and do not reveal Express', async () => {
    const res = await request(app).get('/api/health')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: 'ok' })
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.headers['x-powered-by']).toBeUndefined()
  })

  it('unknown routes are a JSON 404', async () => {
    const res = await request(app).get('/api/nope')
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'Not found.' })
  })
})
