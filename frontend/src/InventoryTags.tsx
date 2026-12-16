import { useState } from 'react'
import { Check, Search, Tags, X } from 'lucide-react'
import type { TagInfo } from './api'
import { Sheet } from './ui'
import './tags.css'

export function cleanTagName(name: string) {
  return name.trim().replace(/\s+/g, ' ')
}

export function tagKey(name: string) {
  return cleanTagName(name.normalize('NFKC')).toLowerCase()
}

export function TagFilterChip({ name, count, pressed, onToggle }: {
  name: string
  count?: number
  pressed: boolean
  onToggle: (name: string) => void
}) {
  return (
    <button type="button" className="tag-chip tag-filter-chip" aria-pressed={pressed} title={name}
      onClick={() => onToggle(name)}>
      {pressed && <Check size={13} aria-hidden="true" />}
      <span className="tag-chip-label">{name}</span>
      {count !== undefined && <span className="tag-owned-count">
        {count.toLocaleString()}<span className="sr-only"> owned</span>
      </span>}
    </button>
  )
}

export default function InventoryTags({ tags, selected, onToggle, onClear }: {
  tags: TagInfo[]
  selected: string[]
  onToggle: (name: string) => void
  onClear: () => void
}) {
  const [allTagsOpen, setAllTagsOpen] = useState(false)
  const [search, setSearch] = useState('')
  const selectedKeys = new Set(selected.map(tagKey))
  const byKey = new Map(tags.map((tag) => [tagKey(tag.name), tag]))
  const quickTags = tags.filter((tag) => tag.pinned || tag.owned_count > 0).sort((left, right) =>
    Number(right.pinned) - Number(left.pinned) || right.owned_count - left.owned_count || left.name.localeCompare(right.name),
  ).slice(0, 6)
  const quickKeys = new Set(quickTags.map((tag) => tagKey(tag.name)))
  const extraSelected = selected.filter((name) => !quickKeys.has(tagKey(name))).map((name) => {
    const tag = byKey.get(tagKey(name))
    return { name: tag?.name ?? name, owned_count: tag?.owned_count }
  })
  const visibleTags = [...extraSelected, ...quickTags]
  const searchKey = tagKey(search)
  const matches = allTagsOpen ? tags.filter((tag) => tagKey(tag.name).includes(searchKey)) : []

  function openAllTags() {
    setSearch('')
    setAllTagsOpen(true)
  }

  return (
    <section className="inventory-tags" aria-label="Tag filters">
      <div className="tag-filter-bar">
        <div className="tag-filter-strip">
          {visibleTags.map(({ name, owned_count }) => <TagFilterChip key={name}
            name={name} count={owned_count} pressed={selectedKeys.has(tagKey(name))} onToggle={onToggle} />)}
        </div>
        <div className="tag-filter-actions">
          {selected.length > 0 && <button type="button" className="icon-button tag-clear"
            aria-label="Clear tag filters" onClick={onClear}><X size={16} aria-hidden="true" /></button>}
          <button type="button" className="tag-chip tag-action-chip" aria-haspopup="dialog" onClick={openAllTags}>
            <Tags size={14} aria-hidden="true" /> All tags
          </button>
        </div>
      </div>
      {allTagsOpen && <Sheet title="All tags" onClose={() => setAllTagsOpen(false)}>
        <div className="tag-browser">
          <label className="search-field">
            <Search size={18} aria-hidden="true" />
            <input type="search" aria-label="Search tags" placeholder="Search tags" autoComplete="off" value={search}
              onChange={(event) => setSearch(event.target.value)} />
          </label>
          {selected.length > 0 && <div className="tag-browser-selection">
            <span className="muted">{selected.length.toLocaleString()} selected</span>
            <button className="quiet" type="button" aria-label="Clear tag filters" onClick={onClear}>Clear</button>
          </div>}
          {matches.length > 0 ? <div className="tag-set tag-browser-options" role="group" aria-label="Available tags">
            {matches.map(({ name, owned_count }) => <TagFilterChip key={name} name={name} count={owned_count}
              pressed={selectedKeys.has(tagKey(name))} onToggle={onToggle} />)}
          </div> : <p className="muted tag-browser-empty">{searchKey ? 'No matching tags.' : 'No tags yet.'}</p>}
        </div>
      </Sheet>}
    </section>
  )
}
