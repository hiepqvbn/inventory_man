import { useState } from 'react'
import { Check, Search, Tags } from 'lucide-react'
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
  const visibleTags = new Map<string, { name: string; count?: number }>(
    quickTags.map((tag) => [tagKey(tag.name), { name: tag.name, count: tag.owned_count }]),
  )
  for (const name of selected) {
    const key = tagKey(name)
    const tag = byKey.get(key)
    if (!visibleTags.has(key)) visibleTags.set(key, { name: tag?.name ?? name, count: tag?.owned_count })
  }
  const searchKey = tagKey(search)
  const matches = allTagsOpen ? tags.filter((tag) => tagKey(tag.name).includes(searchKey)) : []

  function openAllTags() {
    setSearch('')
    setAllTagsOpen(true)
  }

  return (
    <section className="inventory-tags" aria-label="Tag filters">
      <div className="tag-set tag-filter-strip">
        {[...visibleTags.values()].map(({ name, count }) => <TagFilterChip key={name}
          name={name} count={count} pressed={selectedKeys.has(tagKey(name))} onToggle={onToggle} />)}
        <button type="button" className="tag-chip tag-action-chip" aria-haspopup="dialog" onClick={openAllTags}>
          <Tags size={15} aria-hidden="true" /> All tags
        </button>
        {selected.length > 0 && <button type="button" className="tag-chip tag-action-chip"
          aria-label="Clear tag filters" onClick={onClear}>Clear</button>}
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
