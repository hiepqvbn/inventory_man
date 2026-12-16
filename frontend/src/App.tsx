import { useEffect, useRef, useState } from 'react'
import { Archive, Bookmark, CheckCircle2, House, Package2, Plus, Settings as SettingsIcon } from 'lucide-react'
import DashboardPage, { type HomePanel, type SpendingView } from './Dashboard'
import { defaultFilters, filtersAfterAdd, isOwnedStatus, InventoryPage, ItemDetail, ItemEditor, type EditorDefaults, type Filters } from './Inventory'
import Settings from './Settings'
import TagManagement from './TagManagement'
import { WishlistDetail, WishlistEditor, WishlistPage } from './Wishlist'
import { purposes, type Dashboard, type Item, type TagInfo, type Theme, type WishlistItem } from './api'
import { InlineError, useResource } from './ui'

const tabs = [
  { route: 'home', label: 'Home', icon: House },
  { route: 'inventory', label: 'Inventory', icon: Archive },
  { route: 'wishlist', label: 'Wishlist', icon: Bookmark },
] as const

type Tab = typeof tabs[number]['route']
type Page = Tab | 'settings' | 'tags'
type Modal = { kind: 'item-editor'; item?: Item; defaults?: EditorDefaults } | { kind: 'item-detail'; item: Item }
  | { kind: 'wishlist-editor'; item?: WishlistItem } | { kind: 'wishlist-detail'; item: WishlistItem }

function currentPage(): Page {
  const hash = location.hash.slice(1)
  if (hash === 'settings' || hash === 'tags' || hash === 'inventory' || hash === 'wishlist') return hash
  return 'home'
}

function storedTheme(): Theme {
  try {
    const theme = localStorage.getItem('inventory-theme')
    if (theme === 'light' || theme === 'dark') return theme
  } catch {
    // Storage can be disabled by the browser.
  }
  return 'system'
}

export default function App() {
  const [page, setPage] = useState(currentPage)
  const [theme, setTheme] = useState(storedTheme)
  const [filters, setFilters] = useState<Filters>(defaultFilters)
  const [homePanel, setHomePanel] = useState<HomePanel>(null)
  const [spendingView, setSpendingView] = useState<SpendingView>('year')
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState('')
  const [modal, setModal] = useState<Modal | null>(null)
  const lastTab = useRef<Tab>('home')
  const noticeTimer = useRef<number | undefined>(undefined)
  const categories = useResource<string[]>('/categories', revision)
  const tags = useResource<TagInfo[]>('/tags/catalog', revision)
  const dashboard = useResource<Dashboard>('/dashboard', revision, page === 'home')
  const { ownedOnly, tags: selectedTags, ...itemFilters } = filters
  const itemQuery = new URLSearchParams(Object.entries(itemFilters).filter(([, value]) => value))
  for (const tag of selectedTags) itemQuery.append('tag', tag)
  const inventory = useResource<Item[]>('/items?' + itemQuery.toString(), revision, page === 'inventory')
  const matchingItems = ownedOnly ? inventory.data?.filter((item) => isOwnedStatus(item.status)) : inventory.data
  const wishlist = useResource<WishlistItem[]>('/wishlist', revision, page === 'wishlist')

  useEffect(() => {
    function onHashChange() {
      setModal(null)
      setPage(currentPage())
      window.scrollTo(0, 0)
    }
    function refreshFromEvent() { setRevision((value) => value + 1) }
    function onVisible() { if (!document.hidden) refreshFromEvent() }
    window.addEventListener('hashchange', onHashChange)
    window.addEventListener('online', refreshFromEvent)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('hashchange', onHashChange)
      window.removeEventListener('online', refreshFromEvent)
      document.removeEventListener('visibilitychange', onVisible)
      window.clearTimeout(noticeTimer.current)
    }
  }, [])

  useEffect(() => {
    const preference = matchMedia('(prefers-color-scheme: dark)')
    function applyTheme() {
      document.documentElement.dataset.theme = theme === 'system' ? (preference.matches ? 'dark' : 'light') : theme
      const color = getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim()
      if (color) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
    }
    applyTheme()
    preference.addEventListener('change', applyTheme)
    try { localStorage.setItem('inventory-theme', theme) } catch { /* Storage is optional. */ }
    return () => preference.removeEventListener('change', applyTheme)
  }, [theme])

  useEffect(() => {
    if (page !== 'settings' && page !== 'tags') lastTab.current = page
  }, [page])

  function navigate(to: Page) {
    if (currentPage() !== to) location.hash = to
    setPage(to)
  }

  function refresh() { setRevision((value) => value + 1) }
  function refreshTags(change?: { previous: string; next?: string }) {
    if (change) {
      const { previous, next } = change
      setFilters((current) => {
        const updated = current.tags.map((tag) => tag === previous ? next : tag)
        return { ...current, tags: [...new Set(updated.filter((tag) => tag !== undefined))] }
      })
    }
    refresh()
  }

  function closeModal() { setModal(null) }
  function openItem(item: Item) { setModal({ kind: 'item-detail', item }) }
  function addItem() {
    const defaults = page === 'inventory' ? { category: filters.category, purpose: filters.purpose } : undefined
    setModal({ kind: 'item-editor', defaults })
  }
  function openInventory(next: Filters = defaultFilters) {
    setFilters(next)
    navigate('inventory')
  }

  function openSpendingItems(view: SpendingView, value: string) {
    const next = { ...defaultFilters, ownedOnly: view !== 'year' }
    if (view === 'purpose') next.purpose = purposes.find((purpose) => purpose === value) ?? ''
    else if (view === 'tag') next.tags = [value]
    else next[view] = value
    openInventory(next)
  }

  function notify(message: string) {
    window.clearTimeout(noticeTimer.current)
    setNotice(message)
    noticeTimer.current = window.setTimeout(() => setNotice(''), 3500)
  }

  function saved(message: string) {
    closeModal()
    refresh()
    notify(message)
  }

  const pageErrors = {
    home: dashboard.error,
    inventory: inventory.error || tags.error,
    wishlist: wishlist.error,
    settings: '',
    tags: tags.error,
  }
  const pageError = categories.error || pageErrors[page]
  const safeCategories = categories.data ?? []
  const tagOptions = tags.data ?? []

  return (
    <div className="app-shell" data-page={page}>
      <header className="app-header">
        <div className="frame app-header-inner">
          <a href="#home" className="brand" aria-label="Inventory home"><span className="brand-mark"><Package2 size={21} strokeWidth={1.85} /></span><span>Inventory</span></a>
          <a href="#settings" className="icon-button settings-link" aria-label="Settings" aria-current={page === 'settings' ? 'page' : undefined}><SettingsIcon size={21} strokeWidth={1.85} /></a>
        </div>
      </header>
      <main className="frame app-main" id="main-content">
        {pageError && <div className="connection-banner"><InlineError message={pageError} /><button className="quiet" onClick={refresh}>Retry</button></div>}
        {page === 'home' && <DashboardPage data={dashboard.data} loading={dashboard.loading} onOpen={openItem}
          onSales={() => openInventory({ ...defaultFilters, status: 'To sell' })}
          onCategory={(category) => openInventory({ ...defaultFilters, category })}
          onWishlist={() => navigate('wishlist')}
          openPanel={homePanel} setOpenPanel={setHomePanel} spendingView={spendingView}
          setSpendingView={setSpendingView} onSpendingRow={openSpendingItems} />}
        {page === 'inventory' && <InventoryPage items={matchingItems} filters={filters} setFilters={setFilters} categories={safeCategories} tagOptions={tagOptions} loading={inventory.loading} onOpen={openItem} onAdd={addItem} />}
        {page === 'wishlist' && <WishlistPage items={wishlist.data} loading={wishlist.loading} onOpen={(item) => setModal({ kind: 'wishlist-detail', item })} />}
        {page === 'settings' && <Settings categories={safeCategories} theme={theme} setTheme={setTheme} onChange={refresh} onBack={() => navigate(lastTab.current)} notify={notify} />}
        {page === 'tags' && <TagManagement tags={tagOptions} loading={tags.loading} onChange={refreshTags} onBack={() => navigate('settings')} notify={notify} />}
      </main>
      <footer className="app-footer">
        <nav className="tab-bar" aria-label="Primary navigation">
          {tabs.map(({ route, label, icon: Icon }) => (
            <a key={route} className="tab" aria-current={page === route ? 'page' : undefined} href={'#' + route}><Icon size={21} strokeWidth={1.8} aria-hidden="true" /><span>{label}</span></a>
          ))}
        </nav>
      </footer>
      {page !== 'settings' && page !== 'tags' && <div className="add-dock"><button className="button button-primary quick-add" onClick={page === 'wishlist' ? () => setModal({ kind: 'wishlist-editor' }) : addItem}>
        <Plus size={21} strokeWidth={2.2} /> {page === 'wishlist' ? 'Add to wishlist' : 'Add item'}
      </button></div>}
      {notice && <p className="toast" role="status"><CheckCircle2 size={19} />{notice}</p>}
      {modal?.kind === 'item-editor' && <ItemEditor item={modal.item} defaults={modal.defaults} categories={safeCategories} tagOptions={tagOptions.map((tag) => tag.name)} onClose={closeModal} onSaved={(item, added) => {
        if (added) openInventory(page === 'inventory' ? filtersAfterAdd(filters, item) : defaultFilters)
        saved(added ? 'Item added' : 'Item updated')
      }} />}
      {modal?.kind === 'item-detail' && <ItemDetail item={modal.item} onChanged={refresh} onClose={closeModal} onDeleted={() => saved('Item deleted')} onEdit={() => setModal({ kind: 'item-editor', item: modal.item })} />}
      {modal?.kind === 'wishlist-editor' && <WishlistEditor item={modal.item} categories={safeCategories} onClose={closeModal} onSaved={(added) => saved(added ? 'Added to wishlist' : 'Wishlist item updated')} />}
      {modal?.kind === 'wishlist-detail' && <WishlistDetail item={modal.item} onClose={closeModal} onDeleted={() => saved('Wishlist item deleted')} onEdit={() => setModal({ kind: 'wishlist-editor', item: modal.item })}
        onConverted={(item, added) => {
          if (added) { refresh(); notify('Added to inventory') }
          openItem(item)
        }} />}
    </div>
  )
}
