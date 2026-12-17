import { useState, type FormEvent, type ReactNode } from 'react'
import { Archive, ChevronDown, ExternalLink, Pencil, Search, X } from 'lucide-react'
import {
  conditions, formatDate, frequencies, newId, optionalInteger, optionalWebLink, purposes, request, statusLabel, statusOptions, yen,
  type Condition, type Frequency, type Item, type ItemInput, type Purpose, type Status, type TagInfo,
} from './api'
import { CategoryInput, DeleteControl, Empty, InlineError, PriceInput, PurposeInput, Sheet, useAction } from './ui'
import CategoryIcon from './CategoryIcon'
import ItemMedia from './ItemMedia'
import InventoryTags, { cleanTagName, TagFilterChip, tagKey } from './InventoryTags'
import { formatPurchaseDate, purchaseDraft, PurchaseInput, readPurchaseDraft } from './PurchaseInput'

export const sorts = [['recent', 'Recently added'], ['name', 'Name'], ['price', 'Purchase price'], ['year', 'Purchase date']] as const
export interface Filters {
  q: string
  category: string
  purpose: Purpose | ''
  status: string
  tags: string[]
  year: string
  ownedOnly: boolean
  sort: typeof sorts[number][0]
}

export type EditorDefaults = Pick<Filters, 'category' | 'purpose'>

export const defaultFilters: Filters = { q: '', category: '', purpose: '', status: '', tags: [], year: '', ownedOnly: false, sort: 'recent' }

export function isOwnedStatus(status: string) {
  return status !== 'Sold' && status !== 'Donated' && status !== 'Discarded'
}

export function filtersAfterAdd(filters: Filters, item: Item): Filters {
  const query = filters.q.trim().toLowerCase()
  const searchMatches = [item.name, item.part_number ?? ''].some((value) => value.toLowerCase().includes(query))
  return {
    ...filters,
    ownedOnly: filters.ownedOnly && isOwnedStatus(item.status),
    q: searchMatches ? filters.q : '',
    category: filters.category === item.category ? filters.category : '',
    purpose: filters.purpose === item.purpose ? filters.purpose : '',
    status: filters.status === (item.status === 'Discarded' ? 'Donated' : item.status) ? filters.status : '',
    tags: filters.tags.filter((tag) => item.tags.some((name) => tagKey(name) === tagKey(tag))),
    year: filters.year === (item.purchase_year == null ? 'unknown' : String(item.purchase_year)) ? filters.year : '',
  }
}

function ItemRow({ item, onOpen, saleView, selectedTags, onToggleTag }: {
  item: Item
  onOpen: (item: Item) => void
  saleView: boolean
  selectedTags: ReadonlySet<string>
  onToggleTag: (name: string) => void
}) {
  const [expandedTags, setExpandedTags] = useState(false)
  const price = saleView ? item.estimated_resale_price : item.purchase_price
  const hiddenCount = Math.max(0, item.tags.length - 3)
  const visibleTags = expandedTags ? item.tags : item.tags.slice(0, 3)
  return (
    <li><button type="button" className="item-row" data-tags={visibleTags.length > 0} onClick={() => onOpen(item)}>
      {item.cover_id
        ? <img className="item-icon item-cover" src={'/api/items/' + item.id + '/media/' + item.cover_id} alt="" loading="lazy" />
        : <CategoryIcon category={item.category} />}
      <span className="item-primary">
        <strong title={item.name}>{item.name}</strong>
        <span>{item.category} <span aria-hidden="true">·</span> {item.purpose}</span>
      </span>
      <span className="item-meta">
        <span className="item-price">
          {saleView && <span className="sr-only">Expected selling price </span>}
          {price === null ? '—' : yen(price)}
        </span>
        {item.status !== 'Keep' && <span className="status-label" data-status={item.status}>{statusLabel(item.status)}</span>}
      </span>
    </button>
      {visibleTags.length > 0 && <div className="item-tag-strip" data-expanded={expandedTags}
        role="group" aria-label={'Tags for ' + item.name}>
        {visibleTags.map((tag) => <TagFilterChip key={tag} name={tag} pressed={selectedTags.has(tagKey(tag))}
          onToggle={onToggleTag} />)}
        {hiddenCount > 0 && <button type="button" className="tag-chip tag-action-chip tag-more" aria-expanded={expandedTags}
          aria-label={expandedTags ? 'Show fewer tags' : 'Show ' + hiddenCount + ' more tags'}
          onClick={() => setExpandedTags(!expandedTags)}>{expandedTags ? 'Less' : '+' + hiddenCount}</button>}
      </div>}
    </li>
  )
}

function Filter({ name, value, values, onChange }: {
  name: string
  value: string
  values: readonly (string | { value: string; label: string })[]
  onChange: (value: string) => void
}) {
  const options = values.map((option) => typeof option === 'string' ? { value: option, label: option } : option)
  return (
    <div className="filter-select" data-active={Boolean(value)}>
      <select aria-label={'Filter by ' + name.toLowerCase()} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{name}</option>
        {value && !options.some((option) => option.value === value) && <option>{value}</option>}
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <ChevronDown size={14} aria-hidden="true" />
    </div>
  )
}

function TagMatchSummary({ items }: { items: Item[] }) {
  let owned = 0
  let total = 0
  let unknown = 0
  for (const item of items) {
    if (!isOwnedStatus(item.status)) continue
    owned++
    if (item.purchase_price === null) unknown++
    else total += item.purchase_price
  }

  return (
    <div className="tag-match-summary" aria-label="Matching owned items" role="group">
      <strong>{owned.toLocaleString()} owned {owned === 1 ? 'item' : 'items'}</strong>
      <span>{owned > 0 && owned === unknown ? 'Purchase cost unknown' : yen(total) + ' paid'}
        {unknown > 0 && unknown < owned && ' · ' + unknown.toLocaleString() + (unknown === 1 ? ' price unknown' : ' prices unknown')}
      </span>
    </div>
  )
}

export function InventoryPage({ items, filters, setFilters, categories, tagOptions, loading, onOpen, onAdd }: {
  items: Item[] | undefined
  filters: Filters
  setFilters: (value: Filters) => void
  categories: string[]
  tagOptions: TagInfo[]
  loading: boolean
  onOpen: (item: Item) => void
  onAdd: () => void
}) {
  const selectedTags = new Set(filters.tags.map(tagKey))
  const filtered = Boolean(
    filters.q || filters.category || filters.purpose || filters.status || selectedTags.size || filters.year || filters.ownedOnly,
  )

  function toggleTag(name: string) {
    const key = tagKey(name)
    const tags = selectedTags.has(key) ? filters.tags.filter((tag) => tagKey(tag) !== key) : [...filters.tags, name]
    setFilters({ ...filters, tags })
  }
  const saleView = filters.status === 'To sell'
  const resalePrices = saleView ? items?.flatMap((item) =>
    item.estimated_resale_price === null ? [] : [item.estimated_resale_price],
  ) : undefined
  return (
    <>
      <section className="inventory-controls" aria-label="Search and filters">
        <div className="search-field">
          <Search size={19} aria-hidden="true" />
          <input type="search" aria-label="Search by item name or part number" placeholder="Search name or part number" value={filters.q}
            onChange={(event) => setFilters({ ...filters, q: event.target.value })} />
          {filters.q && <button type="button" className="icon-button" aria-label="Clear search"
            onClick={() => setFilters({ ...filters, q: '' })}><X size={17} /></button>}
        </div>
        <div className="filter-row">
          <Filter name="Category" value={filters.category} values={categories} onChange={(category) => setFilters({ ...filters, category })} />
          <Filter name="Purpose" value={filters.purpose} values={purposes} onChange={(purpose) => setFilters({ ...filters, purpose: purpose as Filters['purpose'] })} />
          <Filter name="Status" value={filters.status} values={statusOptions} onChange={(status) => setFilters({
            ...filters, status, ownedOnly: filters.ownedOnly && isOwnedStatus(status),
          })} />
        </div>
        {(tagOptions.length > 0 || selectedTags.size > 0) && <InventoryTags tags={tagOptions} selected={filters.tags}
          onToggle={toggleTag} onClear={() => setFilters({ ...filters, tags: [] })} />}
      </section>
      {(filters.year || filters.ownedOnly) && <div className="inventory-filter-chips">
        {filters.year && <button className="tag-chip" type="button" aria-label="Clear purchase year filter"
          onClick={() => setFilters({ ...filters, year: '' })}>
          {filters.year === 'unknown' ? 'Unknown purchase year' : 'Purchased in ' + filters.year}
          <X size={14} aria-hidden="true" />
        </button>}
        {filters.ownedOnly && <button className="tag-chip" type="button" aria-label="Clear owned items filter"
          onClick={() => setFilters({ ...filters, ownedOnly: false })}>
          Items owned <X size={14} aria-hidden="true" />
        </button>}
      </div>}
      {resalePrices && items && items.length > 0 && <section className="inventory-resale" aria-label="Resale summary">
        <span>Expected sale total</span>
        <strong>{resalePrices.length ? yen(resalePrices.reduce((sum, price) => sum + price, 0)) : 'Unknown'}</strong>
      </section>}
      <div className="list-toolbar">
        <div aria-live="polite">
          {loading && !items ? 'Loading…' : items && (selectedTags.size > 0
            ? <TagMatchSummary items={items} />
            : items.length + (items.length === 1 ? ' item' : ' items'))}
        </div>
        <label><span>Sort by</span>
          <select aria-label="Sort by" value={filters.sort} onChange={(event) => setFilters({ ...filters, sort: event.target.value as Filters['sort'] })}>
            {sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      {items && (items.length ? (
        <ul className="item-list" aria-label="Inventory items">
          {items.map((item) => <ItemRow key={item.id} item={item} onOpen={onOpen} saleView={saleView}
            selectedTags={selectedTags} onToggleTag={toggleTag} />)}
        </ul>
      ) : (
          <Empty icon={filtered ? <Search size={25} /> : <Archive size={25} />} title={filtered ? 'No matching items' : 'No items yet'} add={filtered ? undefined : onAdd}>
            {filtered ? <button className="quiet" onClick={() => setFilters(defaultFilters)}>Clear filters</button> : 'Add something you own to get started.'}
          </Empty>
      ))}
    </>
  )
}

function resaleFieldLabel(status: Status) {
  if (status === 'To sell') return 'Expected selling price'
  return status === 'Keep' || status === 'Underused' ? 'Estimated resale value' : null
}

function soldDateParts(item?: Item) {
  return {
    purchase_year: item?.sold_year ?? null,
    purchase_month: item?.sold_month ?? null,
    purchase_day: item?.sold_day ?? null,
  }
}

function priceText(amount: number | null) {
  return amount === null ? 'Unknown' : yen(amount)
}

function statusPrice(value: string, label: string) {
  const amount = optionalInteger(value, label)
  if (amount !== null && amount > 999_999_999_999) throw new Error('The ' + label + ' is too large.')
  return amount
}

function previewNetCost(purchase: string, proceeds: string) {
  try {
    const cost = statusPrice(purchase, 'purchase price')
    const sale = statusPrice(proceeds, 'actual selling price')
    return cost === null || sale === null ? null : cost - sale
  } catch {
    return null
  }
}

function readStatusField<T>(read: () => T, visible: boolean, previous: T): T {
  try {
    return read()
  } catch (error) {
    if (visible) throw error
    return previous
  }
}

export function ItemEditor({ item, defaults, categories, tagOptions, onClose, onSaved }: {
  item?: Item
  defaults?: EditorDefaults
  categories: string[]
  tagOptions: string[]
  onClose: () => void
  onSaved: (item: Item, added: boolean) => void
}) {
  const [id] = useState(() => item?.id ?? newId())
  const [name, setName] = useState(item?.name ?? '')
  const [category, setCategory] = useState(item?.category ?? defaults?.category ?? '')
  const [purpose, setPurpose] = useState<Purpose | ''>(item?.purpose ?? defaults?.purpose ?? '')
  const [price, setPrice] = useState(String(item?.purchase_price ?? ''))
  const [purchased, setPurchased] = useState(() => purchaseDraft(item))
  const [purchaseUrl, setPurchaseUrl] = useState(item?.purchase_url ?? '')
  const [condition, setCondition] = useState<Condition | ''>(item?.condition ?? '')
  const [resale, setResale] = useState(String(item?.estimated_resale_price ?? ''))
  const [actualSale, setActualSale] = useState(String(item?.actual_selling_price ?? ''))
  const [soldDate, setSoldDate] = useState(() => purchaseDraft(soldDateParts(item)))
  const [repairCost, setRepairCost] = useState(String(item?.estimated_repair_cost ?? ''))
  const [frequency, setFrequency] = useState<Frequency | ''>(item?.use_frequency ?? '')
  const [status, setStatus] = useState<Status>(item?.status ?? 'Keep')
  const [notes, setNotes] = useState(item?.notes ?? '')
  const [partNumber, setPartNumber] = useState(item?.part_number ?? '')
  const [tags, setTags] = useState(item?.tags ?? [])
  const [tagDraft, setTagDraft] = useState('')
  const [expanded, setExpanded] = useState(false)
  const { busy, error, run } = useAction()
  const resaleLabel = resaleFieldLabel(status)
  const sold = status === 'Sold'
  const needsRepair = status === 'Needs repair'
  const selectedTags = new Set(tags.map(tagKey))
  const draftKey = tagKey(tagDraft)
  const suggestions = draftKey ? tagOptions.filter((tag) => {
    const key = tagKey(tag)
    return !selectedTags.has(key) && key.includes(draftKey)
  }).slice(0, 6) : []

  function withTag(value: string) {
    const key = tagKey(value)
    if (!key || selectedTags.has(key)) return tags
    return [...tags, tagOptions.find((tag) => tagKey(tag) === key) ?? cleanTagName(value)]
  }

  function addTag(value: string) {
    setTags(withTag(value))
    setTagDraft('')
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(async () => {
      if (!name.trim() || !category || !purpose) throw new Error('Enter a name and choose a category and purpose.')
      let dateFields: ReturnType<typeof readPurchaseDraft>
      let link: string | null
      let resalePrice: number | null
      let sellingPrice: number | null
      let repairEstimate: number | null
      let saleDate: ReturnType<typeof readPurchaseDraft>
      try {
        dateFields = readPurchaseDraft(purchased)
        link = optionalWebLink(purchaseUrl)
        resalePrice = readStatusField(
          () => statusPrice(resale, (resaleLabel ?? 'Estimated resale value').toLowerCase()),
          resaleLabel !== null, item?.estimated_resale_price ?? null,
        )
        sellingPrice = readStatusField(
          () => statusPrice(actualSale, 'actual selling price'), sold, item?.actual_selling_price ?? null,
        )
        saleDate = readStatusField(() => readPurchaseDraft(soldDate, 'Sold date'), sold, soldDateParts(item))
        repairEstimate = readStatusField(
          () => statusPrice(repairCost, 'estimated repair cost'), needsRepair, item?.estimated_repair_cost ?? null,
        )
      } catch (error) {
        setExpanded(true)
        throw error
      }
      const fields: ItemInput = {
        name: name.trim(), category, purpose, purchase_price: optionalInteger(price, 'purchase price'),
        ...dateFields, purchase_url: link,
        condition: condition || null, estimated_resale_price: resalePrice, use_frequency: frequency || null,
        actual_selling_price: sellingPrice, estimated_repair_cost: repairEstimate,
        sold_year: saleDate.purchase_year, sold_month: saleDate.purchase_month, sold_day: saleDate.purchase_day,
        status, notes: notes.trim() || null, part_number: partNumber.trim() || null, tags: withTag(tagDraft),
      }
      const saved = await request<Item>(item ? '/items/' + item.id : '/items', {
        method: item ? 'PATCH' : 'POST', body: JSON.stringify(item ? fields : { ...fields, id }),
      })
      onSaved(saved, !item)
    })
  }

  return (
    <Sheet title={item ? 'Edit item' : 'Add item'} onClose={onClose} locked={busy}>
      <form className="stack editor" onSubmit={save}>
        <label className="field"><span>Item name</span>
          <input data-initial-focus required maxLength={200} placeholder="e.g. Camera tripod" value={name}
            onChange={(event) => setName(event.target.value)} />
        </label>
        <CategoryInput value={category} setValue={setCategory} categories={categories} />
        <PurposeInput value={purpose} setValue={setPurpose} />
        <PriceInput label="Purchase price" value={price} setValue={setPrice} />
        <button type="button" className="disclosure" aria-expanded={expanded} aria-controls="optional-item-fields" onClick={() => setExpanded(!expanded)}>
          Optional details <ChevronDown size={18} aria-hidden="true" />
        </button>
        <div id="optional-item-fields" hidden={!expanded} className="stack">
          <label className="field"><span>Status</span>
            <select aria-label="Status" value={status === 'Discarded' ? 'Donated' : status} onChange={(event) => {
              const next = event.target.value as Status
              setStatus(next === 'Donated' && item?.status === 'Discarded' ? 'Discarded' : next)
            }}>
              {statusOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {resaleLabel && <PriceInput label={resaleLabel} value={resale} setValue={setResale} />}
          {sold && <>
            <PriceInput label="Actual selling price" value={actualSale} setValue={setActualSale} />
            <p className="item-net-preview" aria-live="polite">
              <span>Net item cost</span><strong>{priceText(previewNetCost(price, actualSale))}</strong>
            </p>
            <PurchaseInput label="Sold date" value={soldDate} onChange={setSoldDate} />
          </>}
          {needsRepair && <PriceInput label="Estimated repair cost" value={repairCost} setValue={setRepairCost} />}
          <label className="field"><span>Part / model number</span>
            <input value={partNumber} maxLength={160} autoCapitalize="off" spellCheck={false}
              onChange={(event) => setPartNumber(event.target.value)} />
          </label>
          <div className="field">
            <label htmlFor="tag-draft">Tags</label>
            {tags.length > 0 && <ul className="tag-set" aria-label="Selected tags">
              {tags.map((tag) => <li key={tag}>
                <button className="tag-chip" type="button" aria-label={'Remove ' + tag}
                  onClick={() => setTags((current) => current.filter((value) => value !== tag))}>{tag}<X size={14} aria-hidden="true" /></button>
              </li>)}
            </ul>}
            <div className="field-with-action">
              <input id="tag-draft" value={tagDraft} maxLength={48} placeholder="Find or create a tag" autoComplete="off"
                onChange={(event) => setTagDraft(event.target.value)} onKeyDown={(event) => {
                  if (event.key === 'Enter' && tagDraft.trim() && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    addTag(tagDraft)
                  }
                }} />
              <button type="button" className="button button-secondary" disabled={!draftKey || selectedTags.has(draftKey)}
                onClick={() => addTag(tagDraft)}>Add tag</button>
            </div>
            {suggestions.length > 0 && <ul className="tag-set tag-suggestions" aria-label="Suggested tags">
              {suggestions.map((tag) => <li key={tag}><button type="button" className="tag-chip" onClick={() => addTag(tag)}>{tag}</button></li>)}
            </ul>}
          </div>
          <PurchaseInput value={purchased} onChange={setPurchased} />
          <label className="field"><span>Purchase link</span>
            <input inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={2048}
              placeholder="https://" value={purchaseUrl} onChange={(event) => setPurchaseUrl(event.target.value)} />
          </label>
          {isOwnedStatus(status) && <>
            <label className="field"><span>Condition</span>
              <select aria-label="Condition" value={condition} onChange={(event) => setCondition(event.target.value as Condition | '')}>
                <option value="">Unknown</option>{conditions.map((option) => <option key={option}>{option}</option>)}
              </select>
            </label>
            <label className="field"><span>Use frequency</span>
              <select aria-label="Use frequency" value={frequency} onChange={(event) => setFrequency(event.target.value as Frequency | '')}>
                <option value="">Unknown</option>{frequencies.map((option) => <option key={option}>{option}</option>)}
              </select>
            </label>
          </>}
          <label className="field"><span>Notes</span>
            <textarea maxLength={5000} rows={3} value={notes} placeholder={needsRepair ? 'Describe the repair needed' : undefined}
              onChange={(event) => setNotes(event.target.value)} />
          </label>
        </div>
        <InlineError message={error} />
        <button className="button button-primary save-button" disabled={busy}>{busy ? 'Saving…' : 'Save item'}</button>
      </form>
    </Sheet>
  )
}

export function DetailList({ rows }: { rows: Array<[string, ReactNode]> }) {
  return <dl className="detail-list">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}</dl>
}

export function ItemDetail({ item, onEdit, onClose, onDeleted, onChanged }: {
  item: Item
  onChanged: () => void
  onEdit: () => void
  onClose: () => void
  onDeleted: () => void
}) {
  const { busy, error, run } = useAction()
  const resaleLabel = resaleFieldLabel(item.status)
  const financialRows: Array<[string, ReactNode]> = [['Purchase price', priceText(item.purchase_price)]]
  if (item.status === 'Sold') {
    financialRows.push(['Actual selling price', priceText(item.actual_selling_price)], ['Net item cost', priceText(item.net_item_cost)])
    const soldDate = formatPurchaseDate(soldDateParts(item))
    if (soldDate) financialRows.push(['Sold date', soldDate])
  } else if (item.status === 'Needs repair') {
    if (item.estimated_repair_cost !== null) financialRows.push(['Estimated repair cost', yen(item.estimated_repair_cost)])
  } else if (resaleLabel && item.estimated_resale_price !== null) {
    financialRows.push([resaleLabel, yen(item.estimated_resale_price)])
  }
  return (
    <Sheet title={item.name} onClose={onClose} locked={busy}>
      <div className="stack">
        <DetailList rows={[
          ['Category', item.category],
          ['Purpose', <span className="purpose-label" data-purpose={item.purpose.toLowerCase()}><i className="purpose-dot" />{item.purpose}</span>],
          ...financialRows,
          ['Purchased', formatPurchaseDate(item)],
          ...(item.cost_per_month ? [['Cost per month', (item.cost_per_month.approximate ? '≈ ' : '') + yen(item.cost_per_month.amount)] as [string, ReactNode]] : []),
          ...(item.purchase_url ? [['Purchase link', <a className="quiet detail-link" href={item.purchase_url} target="_blank" rel="noopener noreferrer">
            Open purchase page <ExternalLink size={15} aria-hidden="true" />
          </a>] as [string, ReactNode]] : []),
          ...(isOwnedStatus(item.status) ? [['Condition', item.condition], ['Use frequency', item.use_frequency]] as Array<[string, ReactNode]> : []),
          ['Status', statusLabel(item.status)], ['Added', formatDate(item.created_at)], ['Notes', item.notes],
          ...(item.part_number ? [['Part / model number', item.part_number] as [string, ReactNode]] : []),
          ...(item.tags?.length ? [['Tags', item.tags.join(', ')] as [string, ReactNode]] : []),
        ]} />
        <InlineError message={error} />
        <button className="button button-primary" disabled={busy} onClick={onEdit}><Pencil size={16} /> Edit item</button>
        <ItemMedia item={item} onChanged={onChanged} />
        <DeleteControl entity="item" busy={busy} onDelete={() => void run(async () => {
          await request<void>('/items/' + item.id, { method: 'DELETE' })
          onDeleted()
        })} />
      </div>
    </Sheet>
  )
}
