import { useState, type FormEvent } from 'react'
import { ArrowRight, Bookmark, ChevronDown, ChevronRight, ExternalLink, PackageCheck, Pencil } from 'lucide-react'
import { ApiError, decisions, formatDate, optionalInteger, optionalWebLink, request, yen, type Decision, type Item, type Purpose, type WishlistInput, type WishlistItem } from './api'
import { DetailList } from './Inventory'
import { CategoryInput, DeleteControl, Empty, InlineError, PriceInput, PurposeInput, Sheet, useAction } from './ui'

export function WishlistPage({ items, loading, onOpen }: { items: WishlistItem[] | undefined; loading: boolean; onOpen: (item: WishlistItem) => void }) {
  return (
    <>
      <div className="page-head"><h1>Wishlist</h1></div>
      {!items && loading && <p className="muted" role="status">Loading wishlist…</p>}
      {items && (items.length ? (
        <ul className="panel item-list" aria-label="Wishlist items">
          {items.map((item) => (
            <li key={item.id}>
              <button className="item-row" onClick={() => onOpen(item)}>
                <i className="purpose-dot" data-purpose={item.purpose.toLowerCase()} />
                <span className="item-primary"><strong>{item.name}</strong><span>Review {formatDate(item.review_date)}</span></span>
                <span className="status-label" data-decision={item.decision.toLowerCase()}>{item.decision}</span>
                <span className="item-price">{item.estimated_price === null ? '—' : yen(item.estimated_price)}</span>
                <ChevronRight className="row-chevron" size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="panel"><Empty icon={<Bookmark size={25} />} title="Wishlist is empty">Add a purchase you’re considering.</Empty></div>
      ))}
    </>
  )
}

export function WishlistEditor({ item, categories, onClose, onSaved }: {
  item?: WishlistItem
  categories: string[]
  onClose: () => void
  onSaved: (added: boolean) => void
}) {
  const [name, setName] = useState(item?.name ?? '')
  const [category, setCategory] = useState(item?.category ?? '')
  const [purpose, setPurpose] = useState<Purpose | ''>(item?.purpose ?? '')
  const [price, setPrice] = useState(String(item?.estimated_price ?? ''))
  const [alternative, setAlternative] = useState(item?.existing_alternative ?? '')
  const [reason, setReason] = useState(item?.reason_for_buying ?? '')
  const [decision, setDecision] = useState<Decision>(item?.decision ?? 'Waiting')
  const [productUrl, setProductUrl] = useState(item?.product_url ?? '')
  const [expanded, setExpanded] = useState(Boolean(item?.product_url))
  const { busy, error, run } = useAction()

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(async () => {
      if (!name.trim() || !category || !purpose) throw new Error('Enter a name and choose a category and purpose.')
      let productLink: string | null
      try {
        productLink = optionalWebLink(productUrl)
      } catch (error) {
        setExpanded(true)
        throw error
      }
      const input: WishlistInput = {
        name: name.trim(), category, purpose, estimated_price: optionalInteger(price, 'estimated price'),
        existing_alternative: alternative.trim() || null, reason_for_buying: reason.trim() || null,
        decision, product_url: productLink,
      }
      await request<WishlistItem>(item ? '/wishlist/' + item.id : '/wishlist', { method: item ? 'PATCH' : 'POST', body: JSON.stringify(input) })
      onSaved(!item)
    })
  }

  return (
    <Sheet title={item ? 'Edit wishlist item' : 'Add to wishlist'} onClose={onClose} locked={busy}>
      <form className="stack editor" onSubmit={save}>
        <label className="field"><span>Item name</span><input data-initial-focus required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <CategoryInput value={category} setValue={setCategory} categories={categories} />
        <PurposeInput value={purpose} setValue={setPurpose} />
        <PriceInput label="Estimated price" value={price} setValue={setPrice} />
        <label className="field"><span>Existing alternative</span><textarea maxLength={5000} rows={2} value={alternative} onChange={(event) => setAlternative(event.target.value)} /></label>
        <label className="field"><span>Reason for buying</span><textarea maxLength={5000} rows={2} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <label className="field"><span>Decision</span>
          <select aria-label="Decision" value={decision} disabled={Boolean(item?.inventory_item_id)} onChange={(event) => setDecision(event.target.value as Decision)}>{decisions.map((option) => <option key={option}>{option}</option>)}</select>
        </label>
        <button type="button" className="disclosure" aria-expanded={expanded} aria-controls="wishlist-optional-fields"
          onClick={() => setExpanded(!expanded)}>
          Optional details <ChevronDown size={18} aria-hidden="true" />
        </button>
        <div id="wishlist-optional-fields" hidden={!expanded}>
          <label className="field"><span>Product link</span>
            <input inputMode="url" maxLength={2048} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              value={productUrl} onChange={(event) => setProductUrl(event.target.value)} placeholder="https://" />
          </label>
        </div>
        <InlineError message={error} />
        <button className="button button-primary save-button" disabled={busy}>{busy ? 'Saving…' : 'Save wishlist item'}</button>
      </form>
    </Sheet>
  )
}

export function WishlistDetail({ item, onEdit, onClose, onDeleted, onConverted }: {
  item: WishlistItem
  onEdit: () => void
  onClose: () => void
  onDeleted: () => void
  onConverted: (item: Item, added: boolean) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [purchasePrice, setPurchasePrice] = useState(String(item.estimated_price ?? ''))
  const { busy, error, run } = useAction()
  return (
    <Sheet title={item.name} onClose={onClose} locked={busy}>
      <div className="stack">
        <DetailList rows={[
          ['Category', item.category], ['Purpose', item.purpose],
          ['Estimated price', item.estimated_price === null ? null : yen(item.estimated_price)],
          ['Decision', item.decision], ['Date added', formatDate(item.date_added)], ['Review date', formatDate(item.review_date)],
          ['Existing alternative', item.existing_alternative], ['Reason for buying', item.reason_for_buying],
        ]} />
        {item.product_url && <a className="button button-secondary" href={item.product_url} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={16} aria-hidden="true" /> Open product page
        </a>}
        <InlineError message={error} />
        {item.inventory_item_id ? (
          <button className="button button-primary" disabled={busy} onClick={() => void run(async () => {
            try {
              const found = await request<Item>('/items/' + item.inventory_item_id)
              onConverted(found, false)
            } catch (error) {
              if (error instanceof ApiError && error.status === 404) {
                throw new Error('The inventory item linked to this wishlist entry was deleted.')
              }
              throw error
            }
          })}><PackageCheck size={17} /> View in inventory</button>
        ) : item.decision === 'Purchased' && (confirming ? (
          <div className="delete-confirmation convert-confirmation">
            <PriceInput label="Purchase price" value={purchasePrice} setValue={setPurchasePrice} />
            <div className="row-actions">
              <button className="button button-secondary" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
              <button className="button button-primary" disabled={busy} onClick={() => void run(async () => {
                const purchase_price = optionalInteger(purchasePrice, 'purchase price')
                const converted = await request<Item>('/wishlist/' + item.id + '/convert', {
                  method: 'POST', body: JSON.stringify({ purchase_price }),
                })
                onConverted(converted, true)
              })}>{busy ? 'Adding…' : 'Confirm conversion'}</button>
            </div>
          </div>
        ) : (
          <button className="button button-primary" disabled={busy} onClick={() => setConfirming(true)}>Add to inventory <ArrowRight size={17} /></button>
        ))}
        <button className="button button-secondary" disabled={busy} onClick={onEdit}><Pencil size={16} /> Edit wishlist item</button>
        <DeleteControl entity="wishlist item" busy={busy} onDelete={() => void run(async () => {
          await request<void>('/wishlist/' + item.id, { method: 'DELETE' })
          onDeleted()
        })} />
      </div>
    </Sheet>
  )
}
