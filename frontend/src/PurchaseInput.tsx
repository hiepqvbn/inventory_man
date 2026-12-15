import { formatDate, optionalInteger, type ItemInput } from './api'

type PurchaseParts = Pick<ItemInput, 'purchase_year' | 'purchase_month' | 'purchase_day'>
type Precision = 'unknown' | 'year' | 'month' | 'date'

interface PurchaseDraft {
  precision: Precision
  year: string
  month: string
  day: string
}

const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'long', timeZone: 'UTC' })
const monthNames = Array.from({ length: 12 }, (_, month) => monthFormat.format(new Date(Date.UTC(2024, month, 1))))
const unknown: PurchaseParts = { purchase_year: null, purchase_month: null, purchase_day: null }

function dateInputValue(year: string, month: string, day: string) {
  if (!year || !month || !day) return ''
  return [year.padStart(4, '0'), month.padStart(2, '0'), day.padStart(2, '0')].join('-')
}

export function purchaseDraft(item?: PurchaseParts): PurchaseDraft {
  return {
    precision: item?.purchase_day ? 'date' : item?.purchase_month ? 'month' : item?.purchase_year ? 'year' : 'unknown',
    year: String(item?.purchase_year ?? ''),
    month: String(item?.purchase_month ?? ''),
    day: String(item?.purchase_day ?? ''),
  }
}

export function readPurchaseDraft(draft: PurchaseDraft): PurchaseParts {
  if (draft.precision === 'unknown') return unknown
  const today = new Date()
  const year = optionalInteger(draft.year, 'purchase year')
  if (draft.precision === 'year' && year === null) return unknown
  if (year === null || year < 1 || year > today.getFullYear()) {
    throw new Error('Enter a purchase year from 1 to ' + today.getFullYear() + '.')
  }
  const month = draft.precision === 'year' ? null : optionalInteger(draft.month, 'purchase month')
  if (draft.precision !== 'year' && (month === null || month < 1 || month > 12)) {
    throw new Error('Choose a purchase month.')
  }
  const day = draft.precision === 'date' ? optionalInteger(draft.day, 'purchase day') : null
  if (draft.precision === 'date') {
    if (month === null || day === null) throw new Error('Choose a purchase date.')
    const date = new Date(dateInputValue(String(year), String(month), String(day)) + 'T00:00:00')
    if (date.getDate() !== day || date.getMonth() !== month - 1) throw new Error('Choose a valid purchase date.')
    if (date > today) throw new Error('The purchase date must be today or earlier.')
  } else if (year === today.getFullYear() && month !== null && month > today.getMonth() + 1) {
    throw new Error('The purchase month must be this month or earlier.')
  }
  return { purchase_year: year, purchase_month: month, purchase_day: day }
}

export function formatPurchaseDate({ purchase_year: year, purchase_month: month, purchase_day: day }: PurchaseParts) {
  if (!year) return null
  if (!month) return String(year)
  if (!day) return monthNames[month - 1] + ' ' + year
  return formatDate(dateInputValue(String(year), String(month), String(day)))
}

export function PurchaseInput({ value, onChange }: {
  value: PurchaseDraft
  onChange: (value: PurchaseDraft) => void
}) {
  const today = new Date()
  const currentYear = String(today.getFullYear())
  const todayMonth = String(today.getMonth() + 1)
  const todayDay = String(today.getDate())
  return (
    <div className="stack">
      <label className="field"><span>Purchased</span>
        <select aria-label="Purchased" value={value.precision}
          onChange={(event) => onChange({ ...value, precision: event.target.value as Precision })}>
          <option value="unknown">Unknown</option>
          <option value="year">Year only</option>
          <option value="month">Month and year</option>
          <option value="date">Exact date</option>
        </select>
      </label>
      {(value.precision === 'year' || value.precision === 'month') && (
        <div className="field"><label htmlFor="purchase-year">Purchase year</label>
          <div className="field-with-action">
            <input id="purchase-year" inputMode="numeric" maxLength={4} placeholder="Year" value={value.year}
              onChange={(event) => onChange({ ...value, year: event.target.value })} />
            <button className="button button-secondary" type="button" aria-label="Current year"
              onClick={() => onChange({ ...value, year: currentYear })}>{currentYear}</button>
          </div>
        </div>
      )}
      {value.precision === 'month' && (
        <label className="field"><span>Purchase month</span>
          <select aria-label="Purchase month" value={value.month}
            onChange={(event) => onChange({ ...value, month: event.target.value })}>
            <option value="">Choose a month</option>
            {monthNames.map((name, index) => <option key={name} value={String(index + 1)}>{name}</option>)}
          </select>
        </label>
      )}
      {value.precision === 'date' && (
        <div className="field"><label htmlFor="purchase-date">Purchase date</label>
          <div className="field-with-action">
            <input id="purchase-date" type="date" value={dateInputValue(value.year, value.month, value.day)}
              max={dateInputValue(currentYear, todayMonth, todayDay)}
              onChange={(event) => {
                const [year = '', month = '', day = ''] = event.target.value.split('-')
                onChange({ ...value, year, month: month ? String(Number(month)) : '', day })
              }} />
            <button className="button button-secondary" type="button" onClick={() => onChange({
              precision: 'date', year: currentYear, month: todayMonth, day: todayDay,
            })}>Today</button>
          </div>
        </div>
      )}
    </div>
  )
}
