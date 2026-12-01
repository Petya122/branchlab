import React, { useEffect, useState } from 'react'
import { Check, FolderOpen, Link2, Pencil, Save, Trash2, X } from 'lucide-react'
import type { GitGraphState } from '../types/git'
import { LabsApiError, labsApi, shareLinkFor, type LabSummary, type SavedLab } from '../utils/labsApi'

interface SavedLabsModalProps {
  isOpen: boolean
  gitState: GitGraphState
  onClose: () => void
  onOpenLab: (lab: SavedLab) => void
}

const NAME_MAX = 60
const MODEL_LABEL = { gitflow: 'GitFlow', 'trunk-based': 'Trunk-Based', 'github-flow': 'GitHub Flow' } as const

const errorMessage = (err: unknown) => (err instanceof LabsApiError ? err.message : 'Something went wrong.')

const savedAt = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

const smallBtn: React.CSSProperties = { fontSize: '11px', padding: '5px 9px' }

/**
 * "Saved labs": the CRUD screen of the BranchLab API. Save the current lab,
 * list this browser's labs, open, rename, delete, or copy a share link.
 */
export const SavedLabsModal: React.FC<SavedLabsModalProps> = ({ isOpen, gitState, onClose, onOpenLab }) => {
  const [labs, setLabs] = useState<LabSummary[] | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  // READ: load the list once when the dialog opens
  useEffect(() => {
    let cancelled = false
    labsApi
      .list()
      .then((list) => !cancelled && setLabs(list))
      .catch((err: unknown) => {
        if (cancelled) return
        setLabs([])
        setError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (!isOpen) return null

  /** Runs one API call with a shared busy flag and error/status handling. */
  const run = async (action: () => Promise<string | void>) => {
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      const message = await action()
      if (message) setStatus(message)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // CREATE
  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    void run(async () => {
      const saved = await labsApi.save(trimmed, gitState)
      setLabs((prev) => [saved, ...(prev ?? [])])
      setName('')
      return `Saved "${saved.name}".`
    })
  }

  // READ one -> replace the lab
  const handleOpen = (lab: LabSummary) =>
    void run(async () => {
      onOpenLab(await labsApi.get(lab.id))
      onClose()
    })

  // UPDATE
  const handleRename = (e: React.FormEvent) => {
    e.preventDefault()
    if (!renaming || !renaming.name.trim()) return
    const { id, name: newName } = renaming
    void run(async () => {
      const updated = await labsApi.rename(id, newName.trim())
      setLabs((prev) => [updated, ...(prev ?? []).filter((l) => l.id !== id)])
      setRenaming(null)
      return `Renamed to "${updated.name}".`
    })
  }

  // DELETE (the first click only asks for confirmation)
  const handleDelete = (lab: LabSummary) => {
    if (confirmDelete !== lab.id) return setConfirmDelete(lab.id)
    void run(async () => {
      await labsApi.remove(lab.id)
      setLabs((prev) => (prev ?? []).filter((l) => l.id !== lab.id))
      setConfirmDelete(null)
      return `Deleted "${lab.name}".`
    })
  }

  // Share: the link is always shown, copying is a bonus (clipboard can be blocked)
  const handleCopyLink = async (lab: LabSummary) => {
    const url = shareLinkFor(lab.id)
    setError(null)
    try {
      await navigator.clipboard.writeText(url)
      setStatus(`Link copied: ${url}`)
    } catch {
      setStatus(`Share this link: ${url}`)
    }
  }

  const branchCount = Object.keys(gitState.branches).length

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content"
        role="dialog"
        aria-labelledby="saved-labs-title"
        style={{ maxWidth: '560px', maxHeight: '90vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FolderOpen size={18} color="#38bdf8" />
            <div>
              <div id="saved-labs-title" style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Saved Labs
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                Stored on the BranchLab server. Anyone with a lab's link can open it.
              </div>
            </div>
          </div>
          <button
            aria-label="Close"
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
          >
            <X size={18} />
          </button>
        </div>

        {/* CREATE */}
        <form onSubmit={handleSave} className="form-group">
          <label className="form-label" htmlFor="lab-name">
            Save the current lab ({gitState.commits.length} commits, {branchCount} branches)
          </label>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              id="lab-name"
              className="form-input"
              style={{ flex: '1 1 200px' }}
              placeholder="e.g. Hotfix practice"
              maxLength={NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button type="submit" className="action-btn btn-primary" disabled={busy || !name.trim()}>
              <Save size={14} /> Save Lab
            </button>
          </div>
        </form>

        {error && (
          <p role="alert" style={{ color: '#ef4444', fontSize: '12px', margin: '0 0 12px' }}>
            {error}
          </p>
        )}
        {status && (
          <p role="status" style={{ color: '#10b981', fontSize: '12px', margin: '0 0 12px', overflowWrap: 'anywhere' }}>
            {status}
          </p>
        )}

        {/* READ (list), UPDATE, DELETE */}
        <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>
          Your saved labs
        </div>
        {labs === null ? (
          <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Loading...</p>
        ) : labs.length === 0 ? (
          <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>No saved labs yet.</p>
        ) : (
          <ul aria-label="Your saved labs" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '8px' }}>
            {labs.map((lab) => (
              <li
                key={lab.id}
                style={{
                  padding: '10px 12px',
                  background: 'var(--bg-surface-elevated)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                {renaming?.id === lab.id ? (
                  <form onSubmit={handleRename} style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <input
                      className="form-input"
                      style={{ flex: '1 1 160px' }}
                      aria-label={`New name for ${lab.name}`}
                      autoFocus
                      maxLength={NAME_MAX}
                      value={renaming.name}
                      onChange={(e) => setRenaming({ id: lab.id, name: e.target.value })}
                    />
                    <button type="submit" className="action-btn btn-primary" style={smallBtn} disabled={busy || !renaming.name.trim()}>
                      <Check size={12} /> Save
                    </button>
                    <button type="button" className="action-btn btn-ghost" style={smallBtn} onClick={() => setRenaming(null)}>
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
                      {lab.name}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', margin: '2px 0 8px' }}>
                      {MODEL_LABEL[lab.model]} • {lab.commits} commits • {savedAt(lab.updatedAt)}
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        className="action-btn btn-primary"
                        style={smallBtn}
                        disabled={busy}
                        aria-label={`Open ${lab.name}`}
                        onClick={() => handleOpen(lab)}
                      >
                        <FolderOpen size={12} /> Open
                      </button>
                      <button
                        className="action-btn btn-ghost"
                        style={smallBtn}
                        aria-label={`Copy link to ${lab.name}`}
                        onClick={() => void handleCopyLink(lab)}
                      >
                        <Link2 size={12} /> Link
                      </button>
                      <button
                        className="action-btn btn-ghost"
                        style={smallBtn}
                        disabled={busy}
                        aria-label={`Rename ${lab.name}`}
                        onClick={() => setRenaming({ id: lab.id, name: lab.name })}
                      >
                        <Pencil size={12} /> Rename
                      </button>
                      <button
                        className="action-btn btn-ghost"
                        style={{ ...smallBtn, color: '#ef4444', borderColor: confirmDelete === lab.id ? '#ef4444' : undefined }}
                        disabled={busy}
                        aria-label={confirmDelete === lab.id ? `Confirm deleting ${lab.name}` : `Delete ${lab.name}`}
                        onClick={() => handleDelete(lab)}
                      >
                        <Trash2 size={12} /> {confirmDelete === lab.id ? 'Really delete?' : 'Delete'}
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
