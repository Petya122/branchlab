import { randomUUID } from 'node:crypto'
import type { GitGraphState } from '../src/validate.ts'

/** A small but real GitHub Flow lab: main + one feature branch. */
export function sampleState(): GitGraphState {
  return {
    model: 'github-flow',
    commits: [
      { id: 'c1', hash: 'a1b2c3d', message: 'Initial commit', parents: [], branch: 'main', timestamp: 1, author: 'Lead Dev' },
      { id: 'c2', hash: 'e4f5a6b', message: 'feat: login form', parents: ['c1'], branch: 'feature/login', timestamp: 2, author: 'You (Developer)' },
    ],
    branches: {
      main: { name: 'main', targetCommitId: 'c1', color: '#10b981', isProtected: true, isDefault: true },
      'feature/login': { name: 'feature/login', targetCommitId: 'c2', color: '#a855f7' },
    },
    activeBranch: 'feature/login',
    headCommitId: 'c2',
  }
}

export const sampleLab = (name = 'My lab') => ({ name, model: 'github-flow', state: sampleState() })

/** A fresh anonymous browser identity, like crypto.randomUUID() in the frontend. */
export const newOwner = () => randomUUID()
