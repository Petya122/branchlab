import { describe, expect, it } from 'vitest'
import { isLabId, isOwnerToken, validateLab, validateName } from '../src/validate.ts'
import { newOwner, sampleLab } from './fixtures.ts'

/**
 * The validator decides what may be stored and later shown to OTHER visitors
 * through a share link. One test per kind of bad input (equivalence classes).
 */

const errorOf = (body: unknown) => {
  const r = validateLab(body)
  return r.ok ? null : r.error
}

/** A valid lab with one change applied to its state. */
const withState = (change: (s: ReturnType<typeof sampleLab>['state']) => void) => {
  const lab = sampleLab()
  change(lab.state)
  return lab
}

describe('validateName', () => {
  it('trims and accepts 1-60 characters', () => {
    expect(validateName('  ok  ')).toEqual({ ok: true, value: 'ok' })
  })
  it.each([undefined, 42, '', '   ', 'x'.repeat(61)])('rejects %j', (name) => {
    expect(validateName(name).ok).toBe(false)
  })
})

describe('validateLab', () => {
  it('accepts a real lab and returns it unchanged', () => {
    const lab = sampleLab()
    expect(validateLab(lab)).toEqual({ ok: true, value: lab })
  })

  it('drops fields it does not know, so only real lab data is stored', () => {
    const lab = withState((s) => {
      Object.assign(s, { injected: '<script>' })
      Object.assign(s.commits[0], { extra: 1 })
    })
    const r = validateLab(lab)
    expect(r.ok && Object.keys(r.value.state)).toEqual(['commits', 'branches', 'activeBranch', 'headCommitId', 'model'])
    expect(r.ok && r.value.state.commits[0]).not.toHaveProperty('extra')
  })

  it('keeps a branch called __proto__ as a plain key (no prototype pollution)', () => {
    const lab = sampleLab()
    const state = JSON.parse(
      JSON.stringify(lab.state).replace('"branches":{', '"branches":{"__proto__":{"name":"__proto__","targetCommitId":"c1","color":"#fff"},')
    )
    const r = validateLab({ ...lab, state })
    expect(r.ok).toBe(true)
    expect(r.ok && Object.getPrototypeOf(r.value.state.branches)).toBe(Object.prototype)
    expect(r.ok && Object.hasOwn(r.value.state.branches, '__proto__')).toBe(true)
  })

  it.each([
    ['not an object', [], /JSON object/],
    ['unknown model', { ...sampleLab(), model: 'yolo-flow' }, /model must be one of/],
    ['state model differs', { ...sampleLab(), model: 'gitflow' }, /state.model must match/],
    ['no commits', withState((s) => (s.commits = [])), /1-300 commits/],
    ['301 commits', withState((s) => (s.commits = Array.from({ length: 301 }, (_, i) => ({ ...s.commits[0], id: `c${i}` })))), /1-300 commits/],
    ['duplicate commit ids', withState((s) => (s.commits[1].id = 'c1')), /unique/],
    ['unknown parent', withState((s) => (s.commits[1].parents = ['c42'])), /unknown parent/],
    ['three parents', withState((s) => (s.commits[1].parents = ['c1', 'c1', 'c1'])), /at most 2/],
    ['timestamp not a number', withState((s) => Object.assign(s.commits[0], { timestamp: 'now' })), /timestamp/],
    ['empty message', withState((s) => (s.commits[0].message = '')), /message/],
    ['branch points nowhere', withState((s) => (s.branches.main.targetCommitId = 'c9')), /unknown commit/],
    ['branch key and name differ', withState((s) => (s.branches.main.name = 'master')), /match its key/],
    ['invalid branch name', withState((s) => (s.branches['bad name'] = { name: 'bad name', targetCommitId: 'c1', color: '#fff' })), /valid branch name/],
    ['color is not hex', withState((s) => (s.branches.main.color = 'url(javascript:alert(1))')), /hex color/],
    ['active branch missing', withState((s) => (s.activeBranch = 'develop')), /activeBranch/],
    ['HEAD missing', withState((s) => (s.headCommitId = 'c9')), /headCommitId/],
    ['flag not boolean', withState((s) => Object.assign(s.branches.main, { isProtected: 'yes' })), /true or false/],
  ])('rejects: %s', (_case, body, error) => {
    expect(errorOf(body)).toMatch(error)
  })
})

describe('ids and tokens', () => {
  it('accepts a browser UUID as owner token, nothing else', () => {
    expect(isOwnerToken(newOwner())).toBe(true)
    expect(isOwnerToken('let-me-in')).toBe(false)
    expect(isOwnerToken(undefined)).toBe(false)
  })
  it('lab ids are exactly 10 base62 characters', () => {
    expect(isLabId('aZ09aZ09aZ')).toBe(true)
    expect(isLabId('aZ09aZ09a')).toBe(false)
    expect(isLabId('../../etc/')).toBe(false)
  })
})
