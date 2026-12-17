import { useState, type CSSProperties } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { yen, type Dashboard, type Item } from './api'
import { formatPurchaseDate } from './PurchaseInput'

export type HomePanel = 'spending' | 'monthly' | null
export type SpendingView = 'year' | 'purpose' | 'category' | 'tag'

const spendingViews: { value: SpendingView; label: string }[] = [
  { value: 'year', label: 'By year' },
  { value: 'purpose', label: 'Purpose' },
  { value: 'category', label: 'Category' },
  { value: 'tag', label: 'Tag' },
]
const shortMonth = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' })
const fullMonth = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 })
const visibleCategories = 5

function itemCount(count: number) {
  return count.toLocaleString() + (count === 1 ? ' item' : ' items')
}

function missingPriceCount(count: number) {
  return count.toLocaleString() + (count === 1 ? ' missing price' : ' missing prices')
}

function paidAmount(total: number, items: number, missingPrices: number) {
  return items > 0 && items === missingPrices ? 'Unknown' : yen(total)
}

function monthDate(month: string) {
  return new Date(month + '-01T00:00:00Z')
}

function MonthlyPurchases({ periods }: { periods: Dashboard['monthly_purchases'] }) {
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null)
  const current = periods.at(-1)
  const selected = periods.find((period) => period.month === selectedMonth)
  const largest = Math.max(0, ...periods.map((period) => period.total))
  const hasRecordedPurchases = periods.some((period) => period.items > 0)
  return (
    <section className="home-section home-purchases" aria-labelledby="monthly-purchases-heading">
      <div className="home-section-heading">
        <h2 id="monthly-purchases-heading" className="section-title">Purchases</h2>
        {current && <time className="home-purchase-date muted" dateTime={current.month}>
          {fullMonth.format(monthDate(current.month))}
        </time>}
      </div>
      {current && <div className="home-monthly-overview">
        <strong className="summary-money">{paidAmount(current.total, current.items, current.missing_prices)}</strong>
        <span className="muted">{current.items.toLocaleString()}{current.items === 1 ? ' new item' : ' new items'} this month</span>
      </div>}
      <p id="home-month-chart-scope" className="sr-only">Uses recorded purchase months, including sold, donated, and discarded items.</p>
      <ol className="home-month-chart" aria-label="Purchase spending over six calendar months" aria-describedby="home-month-chart-scope">
        {periods.map((period) => {
          const date = monthDate(period.month)
          const amount = paidAmount(period.total, period.items, period.missing_prices)
          const height = largest ? period.total / largest * 100 : 0
          return (
            <li key={period.month} aria-current={period === current ? 'date' : undefined}>
              <button type="button" className="home-month-button" aria-pressed={period === selected}
                aria-label={fullMonth.format(date) + ' · ' + amount + ' · ' + itemCount(period.items)}
                onClick={() => setSelectedMonth(period === selected ? null : period.month)}>
                <span className="home-month-column" aria-hidden="true">
                  <i className="home-month-bar" style={{ height: height + '%' }} data-spent={height > 0} />
                </span>
                <span className="home-month-label" aria-hidden="true">{shortMonth.format(date)}</span>
              </button>
            </li>
          )
        })}
      </ol>
      <div role="status">
        {selected && <p className="home-note">
          {fullMonth.format(monthDate(selected.month))} · {paidAmount(selected.total, selected.items, selected.missing_prices)}
          {' · ' + itemCount(selected.items)}
          {selected.missing_prices > 0 && ' · ' + missingPriceCount(selected.missing_prices)}
        </p>}
      </div>
      {!hasRecordedPurchases && <p className="home-note">Add a purchase month to include an item in this chart.</p>}
      {current && current.missing_prices > 0 && <p className="home-note">{missingPriceCount(current.missing_prices)} this month.</p>}
    </section>
  )
}

function CategorySpending({ categories, onCategory }: {
  categories: Dashboard['purchase_history_by_category']
  onCategory: (category: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const total = categories.reduce((sum, category) => sum + category.total, 0)
  const rows = expanded ? categories : categories.slice(0, visibleCategories)
  return (
    <section className="home-section" aria-labelledby="category-spending-heading">
      <h2 id="category-spending-heading" className="section-title">Spending by category</h2>
      {rows.length > 0 ? <>
        <ul className="home-category-list" id="home-category-list">
          {rows.map(({ label, total: cost, items, missing_prices }) => {
            const share = total > 0 && items !== missing_prices ? cost / total : null
            return <li key={label}>
              <button type="button" className="home-category-row" onClick={() => onCategory(label)}>
                <span className="home-category-label">{label}</span>
                <span className="home-category-value">
                  <small className="muted">{paidAmount(cost, items, missing_prices)}</small>
                  {share !== null && <strong>{share > 0 && share < 0.001 ? '<0.1%' : percent.format(share)}</strong>}
                </span>
                <span className="home-category-track" aria-hidden="true">
                  <i style={{ width: (share ?? 0) * 100 + '%' }} />
                </span>
              </button>
            </li>
          })}
        </ul>
        {categories.length > visibleCategories && <button className="quiet" type="button"
          aria-expanded={expanded} aria-controls="home-category-list" onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show fewer categories' : 'Show all categories'}
        </button>}
        <p className="home-note">Purchase history includes sold, donated, and discarded items. Shares use known prices.</p>
      </> : <p className="home-note">Add an item to see spending by category.</p>}
    </section>
  )
}

function spendingRows(data: Dashboard, view: SpendingView) {
  if (view === 'year') {
    return data.spending_by_year.map(({ year, total, items, missing_prices }) => ({
      value: String(year ?? 'unknown'), label: String(year ?? 'Unknown year'),
      amount: paidAmount(total, items, missing_prices),
      detail: missing_prices ? itemCount(items) + ' · ' + missingPriceCount(missing_prices) : itemCount(items),
    }))
  }
  if (view === 'tag') {
    return data.spending_by_tag.map(({ label, total, items, missing_prices }) => ({
      value: label, label, amount: paidAmount(total, items, missing_prices),
      detail: missing_prices ? missingPriceCount(missing_prices) : '',
    }))
  }
  const entries = view === 'purpose' ? data.spending_by_purpose : data.spending_by_category
  return entries.map(({ label, total }) => ({ value: label, label, amount: yen(total), detail: '' }))
}

function SpendingDetails({ data, view, onViewChange, onRow }: {
  data: Dashboard
  view: SpendingView
  onViewChange: (view: SpendingView) => void
  onRow: (view: SpendingView, value: string) => void
}) {
  const rows = spendingRows(data, view)
  return (
    <>
      <div className="spending-switches" role="group" aria-label="Group spending by">
        {spendingViews.map(({ value, label }) => (
          <button key={value} type="button" aria-pressed={view === value} onClick={() => onViewChange(value)}>{label}</button>
        ))}
      </div>
      {view === 'year' && <p className="muted tag-spending-note">Includes sold, donated, and discarded items.</p>}
      {view !== 'year' && <p className="muted tag-spending-note">
        Items you own{data.missing_prices > 0 && ' · ' + missingPriceCount(data.missing_prices)}
      </p>}
      {view === 'tag' && rows.length > 0 && <p className="muted tag-spending-note">An item can count toward several tags.</p>}
      {rows.length ? <ul className="tag-spending">
        {rows.map(({ value, label, amount, detail }) => <li key={value}>
          <button type="button" className="tag-spending-row" onClick={() => onRow(view, value)}>
            <span className="dashboard-year-summary">
              <span className={view === 'purpose' ? 'purpose-label' : undefined}
                data-purpose={view === 'purpose' ? value.toLowerCase() : undefined}>
                {view === 'purpose' && <i className="purpose-dot" aria-hidden="true" />}{label}
              </span>
              {detail && <small className="muted">{detail}</small>}
            </span>
            <strong>{amount}</strong>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </li>)}
      </ul> : <p className="muted tag-spending-note">{view === 'tag' ? 'Add a tag to see its spending.' : 'No spending recorded.'}</p>}
    </>
  )
}

function FinancialOverview({ data }: { data: Dashboard }) {
  const { historical_purchase_cost, actual_sale_proceeds, net_spending, missing_purchase_prices, missing_selling_prices } = data.financial_summary
  const net = net_spending === null ? 'Unknown' : yen(net_spending)
  const missing = [
    missing_purchase_prices > 0 && itemCount(missing_purchase_prices) + ' missing a purchase price',
    missing_selling_prices > 0 && itemCount(missing_selling_prices) + ' missing a selling price',
  ].filter(Boolean)

  return (
    <section className="home-totals" aria-label="Ownership overview">
      <div className="home-stat">
        <p className="summary-label">Net spending</p>
        <p className="summary-money" id="net-spending-value" data-long={net.length > 10}
          aria-describedby={missing.length ? 'financial-summary-note' : undefined}
          style={{ '--money-characters': Math.max(10, net.length) } as CSSProperties}>{net}</p>
      </div>
      <div className="home-stat">
        <p className="summary-label">Items owned</p>
        <p className="summary-money">{data.owned_items.toLocaleString()}</p>
      </div>
      <dl className="home-financial-breakdown">
        <div>
          <dt className="summary-label">Historical purchase cost</dt>
          <dd>{historical_purchase_cost === null ? 'Unknown' : yen(historical_purchase_cost)}</dd>
        </div>
        <div>
          <dt className="summary-label">Actual sale proceeds</dt>
          <dd>{actual_sale_proceeds === null ? 'Unknown' : yen(actual_sale_proceeds)}</dd>
        </div>
      </dl>
      {missing.length > 0 && <p className="home-note home-financial-note" id="financial-summary-note">
        Incomplete totals · {missing.join(' · ')}
      </p>}
    </section>
  )
}

export default function DashboardPage({
  data, loading, onOpen, onSales, onCategory, onWishlist, openPanel, setOpenPanel,
  spendingView, setSpendingView, onSpendingRow,
}: {
  data: Dashboard | undefined
  loading: boolean
  onOpen: (item: Item) => void
  onSales: () => void
  onCategory: (category: string) => void
  onWishlist: () => void
  openPanel: HomePanel
  setOpenPanel: (panel: HomePanel) => void
  spendingView: SpendingView
  setSpendingView: (view: SpendingView) => void
  onSpendingRow: (view: SpendingView, value: string) => void
}) {
  const isSpendingOpen = openPanel === 'spending'
  const isMonthlyOpen = openPanel === 'monthly'
  return (
    <>
      {!data && loading && <p className="muted" role="status">Loading inventory…</p>}
      {data && <div className="home-stack">
        <FinancialOverview data={data} />
        <MonthlyPurchases periods={data.monthly_purchases} />
        <CategorySpending categories={data.purchase_history_by_category} onCategory={onCategory} />
        <section className="home-section" aria-labelledby="reconsider-heading">
          <h2 className="section-title" id="reconsider-heading">Things to reconsider</h2>
          <div className="home-action-list">
            <button type="button" className="home-row" onClick={onSales}>
              <strong>To sell</strong>
              <span className="home-row-value">
                <span className="muted">{itemCount(data.items_for_sale)}</span>
                {data.items_for_sale > 0 && <small className="muted">
                  {data.items_for_sale === data.missing_expected_sale_prices
                    ? 'Expected proceeds unknown'
                    : yen(data.estimated_resale_value) + ' expected'}
                </small>}
                {data.missing_expected_sale_prices > 0 && data.missing_expected_sale_prices < data.items_for_sale
                  && <small className="muted">{itemCount(data.missing_expected_sale_prices)} without an estimate</small>}
              </span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <button type="button" className="home-row" onClick={onWishlist}>
              <strong>Review wishlist</strong>
              <span className="home-row-value">
                <span className="muted">{itemCount(data.planned_wishlist.items)} planned</span>
                {data.planned_wishlist.estimated_total !== null && <small className="muted">
                  {yen(data.planned_wishlist.estimated_total)} in estimates
                </small>}
              </span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        </section>
        <section className="home-section" aria-labelledby="recently-purchased-heading">
          <h2 className="section-title" id="recently-purchased-heading">Recently purchased</h2>
          {data.recently_purchased.length ? <ul className="home-action-list">
            {data.recently_purchased.map((item) => <li key={item.id}>
              <button type="button" className="home-row" onClick={() => onOpen(item)}>
                <span className="home-row-label"><strong>{item.name}</strong><small className="muted">{item.category}</small></span>
                <span className="home-row-value">
                  <strong>{item.purchase_price === null ? 'Price unknown' : yen(item.purchase_price)}</strong>
                  <small className="muted">{formatPurchaseDate(item)}</small>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>)}
          </ul> : <p className="home-note">Add a purchase month to see recent purchases.</p>}
        </section>
        <div className="home-options">
          <section>
            <h2><button type="button" className="home-row home-disclosure" aria-expanded={isMonthlyOpen}
              aria-controls="home-monthly" onClick={() => setOpenPanel(isMonthlyOpen ? null : 'monthly')}>
              <span className="section-title">Cost per month</span><ChevronDown size={17} aria-hidden="true" />
            </button></h2>
            <div id="home-monthly" className="home-panel-content" hidden={!isMonthlyOpen}>
              {isMonthlyOpen && (data.monthly_cost_items.length ? <>
                <p className="home-note">Lowest among items you own. ≈ means estimated.</p>
                <ul className="tag-spending">
                  {data.monthly_cost_items.map((item) => item.cost_per_month && <li key={item.id}>
                    <button type="button" className="tag-spending-row" onClick={() => onOpen(item)}>
                      <span>{item.name}</span>
                      <strong>{item.cost_per_month.approximate ? '≈ ' : ''}{yen(item.cost_per_month.amount)} <span className="muted">/mo</span></strong>
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </li>)}
                </ul>
              </> : <p className="home-note">Add a purchase price and date to see cost over time.</p>)}
            </div>
          </section>
          <section>
            <h2><button type="button" className="home-row home-disclosure" aria-expanded={isSpendingOpen}
              aria-controls="home-spending" onClick={() => setOpenPanel(isSpendingOpen ? null : 'spending')}>
              <span className="section-title">Spending details</span><ChevronDown size={17} aria-hidden="true" />
            </button></h2>
            <div id="home-spending" className="home-panel-content" hidden={!isSpendingOpen}>
              {isSpendingOpen && <SpendingDetails data={data} view={spendingView} onViewChange={setSpendingView} onRow={onSpendingRow} />}
            </div>
          </section>
        </div>
      </div>}
    </>
  )
}
