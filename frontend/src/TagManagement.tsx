import { useState } from 'react'
import { ArrowLeft, Check, GitMerge, MoreHorizontal, Pencil, Pin, Search, Trash2, X } from 'lucide-react'
import { request, type TagInfo } from './api'
import { cleanTagName, tagKey } from './InventoryTags'
import { InlineError, Sheet, useAction } from './ui'
import './tag-management.css'

type TagChange = { previous: string; next?: string }

type ManagementCallbacks = {
  onChange: (changed?: TagChange) => void
  notify: (message: string) => void
}

type TagManagementProps = ManagementCallbacks & {
  tags: TagInfo[]
  loading: boolean
  onBack: () => void
}

function tagPath(name: string) {
  return '/tags?name=' + encodeURIComponent(name)
}

function TagSearch({ label, value, onChange }: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="search-field">
      <Search size={18} aria-hidden="true" />
      <input type="search" aria-label={label} value={value} placeholder={label}
        onChange={(event) => onChange(event.target.value)} />
      {value && <button type="button" className="icon-button" aria-label={'Clear ' + label.toLowerCase()}
        onClick={() => onChange('')}><X size={17} aria-hidden="true" /></button>}
    </div>
  )
}

function itemCount(tag: TagInfo) {
  if (tag.owned_count !== tag.item_count) {
    return tag.owned_count + ' owned · ' + tag.item_count + ' total'
  }
  return tag.item_count + (tag.item_count === 1 ? ' item' : ' items')
}

export default function TagManagement({ tags, loading, onChange, onBack, notify }: TagManagementProps) {
  const [search, setSearch] = useState('')
  const [managing, setManaging] = useState<TagInfo | null>(null)
  const [pinningName, setPinningName] = useState('')
  const { busy, error, run } = useAction()
  const searchKey = tagKey(search)
  const matching = tags.filter((tag) => tagKey(tag.name).includes(searchKey))

  function togglePin(tag: TagInfo) {
    setPinningName(tag.name)
    void run(async () => {
      await request(tagPath(tag.name), { method: 'PATCH', body: JSON.stringify({ pinned: !tag.pinned }) })
      onChange()
      notify(tag.pinned ? 'Tag unpinned' : 'Tag pinned')
    })
  }

  return (
    <div className="settings-page tag-management">
      <button className="button button-secondary settings-back" type="button" onClick={onBack}>
        <ArrowLeft size={17} aria-hidden="true" /> Settings
      </button>
      <header className="page-head"><h1>Tag Management</h1></header>
      <TagSearch label="Search tags" value={search} onChange={setSearch} />

      {loading && !tags.length && <p role="status" className="muted">Loading tags…</p>}
      {!loading && !matching.length && <p role="status" className="muted">
        {searchKey ? 'No matching tags.' : 'Add tags while editing an inventory item.'}
      </p>}
      {matching.length > 0 && (
        <ul className="panel tag-management-list" aria-label="Tags">
          {matching.map((tag) => (
            <li key={tag.name}>
              <div className="tag-management-row">
                <span className="tag-management-label">
                  <strong>{tag.name}</strong>
                  <small className="muted">{itemCount(tag)}</small>
                </span>
                <button className="icon-button tag-management-pin" type="button" data-pinned={tag.pinned}
                  aria-label={(tag.pinned ? 'Unpin ' : 'Pin ') + tag.name} title={tag.pinned ? 'Unpin tag' : 'Pin tag'}
                  disabled={busy || loading} onClick={() => togglePin(tag)}>
                  <Pin size={18} aria-hidden="true" />
                </button>
                <button className="icon-button" type="button" aria-label={'Manage ' + tag.name}
                  disabled={busy} onClick={() => setManaging(tag)}>
                  <MoreHorizontal size={20} aria-hidden="true" />
                </button>
              </div>
              {pinningName === tag.name && error && <div className="tag-management-row-error"><InlineError message={error} /></div>}
            </li>
          ))}
        </ul>
      )}

      {managing && <TagDialog tag={managing} tags={tags} onChange={onChange} notify={notify} onClose={() => setManaging(null)} />}
    </div>
  )
}

type TagOperation = 'actions' | 'rename' | 'merge' | 'delete'
const titles = { actions: 'Manage tag', rename: 'Rename tag', merge: 'Merge tag', delete: 'Delete tag' }

function TagDialog({ tag, tags, onChange, onClose, notify }: ManagementCallbacks & {
  tag: TagInfo
  tags: TagInfo[]
  onClose: () => void
}) {
  const [operation, setOperation] = useState<TagOperation>('actions')
  const [name, setName] = useState(tag.name)
  const [search, setSearch] = useState('')
  const [target, setTarget] = useState('')
  const { busy, error, run } = useAction()
  const cleanedName = cleanTagName(name)
  const destinationKey = tagKey(search)
  const destinations = operation === 'merge'
    ? tags.filter((candidate) => candidate.name !== tag.name && tagKey(candidate.name).includes(destinationKey))
    : []

  function apply(path: string, options: RequestInit, message: string, next?: string) {
    void run(async () => {
      await request(path, options)
      onChange({ previous: tag.name, next })
      notify(message)
      onClose()
    })
  }

  return (
    <Sheet title={titles[operation]} locked={busy} onClose={onClose}>
      {operation === 'actions' && (
        <div className="tag-management-actions">
          <p className="tag-management-context"><strong>{tag.name}</strong> <span className="muted">· {itemCount(tag)}</span></p>
          <button className="button button-secondary" type="button" onClick={() => setOperation('rename')}>
            <Pencil size={16} aria-hidden="true" /> Rename
          </button>
          <button className="button button-secondary" type="button" onClick={() => setOperation('merge')} disabled={tags.length < 2}>
            <GitMerge size={16} aria-hidden="true" /> Merge
          </button>
          <button className="button button-destructive-text" type="button" onClick={() => setOperation('delete')}>
            <Trash2 size={16} aria-hidden="true" /> Delete
          </button>
        </div>
      )}

      {operation === 'rename' && (
        <form className="tag-management-form" onSubmit={(event) => {
          event.preventDefault()
          if (cleanedName && cleanedName !== tag.name) {
            apply(tagPath(tag.name), { method: 'PATCH', body: JSON.stringify({ name: cleanedName }) }, 'Tag renamed', cleanedName)
          }
        }}>
          <label className="field"><span>Tag name</span>
            <input value={name} maxLength={48} required autoFocus disabled={busy} onChange={(event) => setName(event.target.value)} />
          </label>
          <InlineError message={error} />
          <div className="row-actions">
            <button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="button button-primary" type="submit" disabled={busy || !cleanedName || cleanedName === tag.name}>
              {busy ? 'Saving…' : 'Save name'}
            </button>
          </div>
        </form>
      )}

      {operation === 'merge' && (
        <div className="tag-management-form">
          <p className="muted tag-management-context">Choose the tag to keep.</p>
          <TagSearch label="Search destination tags" value={search} onChange={setSearch} />
          {destinations.length ? (
            <ul className="tag-set tag-merge-options" aria-label="Destination tags">
              {destinations.map((candidate) => (
                <li key={candidate.name}>
                  <button className="tag-chip tag-filter-chip" type="button" aria-pressed={target === candidate.name}
                    disabled={busy} onClick={() => setTarget(target === candidate.name ? '' : candidate.name)}>
                    {target === candidate.name && <Check size={14} aria-hidden="true" />}
                    <span className="tag-chip-label">{candidate.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="muted">No matching destinations.</p>}
          {target && <p className="tag-management-context">
            Merge <strong>{tag.name}</strong> into <strong>{target}</strong>?
          </p>}
          <InlineError message={error} />
          <div className="row-actions">
            <button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="button button-danger" type="button" disabled={busy || !target}
              onClick={() => apply('/tags/merge', { method: 'POST', body: JSON.stringify({ source: tag.name, target }) }, 'Tags merged', target)}>
              {busy ? 'Merging…' : 'Merge tags'}
            </button>
          </div>
        </div>
      )}

      {operation === 'delete' && (
        <div className="tag-management-form">
          <p className="tag-management-context">Remove the tag <strong>{tag.name}</strong> from its associated items?</p>
          <InlineError message={error} />
          <div className="row-actions">
            <button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="button button-danger" type="button" disabled={busy}
              onClick={() => apply(tagPath(tag.name), { method: 'DELETE' }, 'Tag deleted')}>
              {busy ? 'Deleting…' : 'Delete tag'}
            </button>
          </div>
        </div>
      )}
    </Sheet>
  )
}
