import { useId, useState, type ChangeEvent } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { formatDate, type ItemInput } from './api'
import { Sheet } from './ui'
import './purchase-input.css'

type PurchaseParts = Pick<ItemInput, 'purchase_year' | 'purchase_month' | 'purchase_day'>

const unknown: PurchaseParts = { purchase_year: null, purchase_month: null, purchase_day: null }
const datePattern = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/
const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'long', timeZone: 'UTC' })
const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' })
const monthNames = Array.from({ length: 12 }, (_, month) => monthFormat.format(new Date(Date.UTC(2024, month, 1))))
const weekdays = Array.from({ length: 7 }, (_, day) => weekdayFormat.format(new Date(Date.UTC(2024, 0, 7 + day))))

function dateString(year: number, month: number | null = null, day: number | null = null) {
  const parts = [String(year).padStart(4, '0')]
  if (month !== null) parts.push(String(month).padStart(2, '0'))
  if (day !== null) parts.push(String(day).padStart(2, '0'))
  return parts.join('-')
}

function localDateString(date = new Date()) {
  return dateString(date.getFullYear(), date.getMonth() + 1, date.getDate())
}

function daysInMonth(year: number, month: number) {
  const end = new Date(0)
  end.setUTCFullYear(year, month, 0)
  return end.getUTCDate()
}

export function purchaseDraft(item?: PurchaseParts) {
  return item?.purchase_year ? dateString(item.purchase_year, item.purchase_month, item.purchase_day) : ''
}

export function readPurchaseDraft(value: string, label = 'Purchase date'): PurchaseParts {
  const draft = value.trim()
  if (!draft) return unknown
  const name = label.toLowerCase()
  const match = datePattern.exec(draft)
  if (!match) throw new Error('Enter the ' + name + ' as YYYY, YYYY-MM, or YYYY-MM-DD.')

  const year = Number(match[1])
  const month = match[2] === undefined ? null : Number(match[2])
  const day = match[3] === undefined ? null : Number(match[3])
  if (year === 0 || (month !== null && (month < 1 || month > 12))
    || (month !== null && day !== null && (day < 1 || day > daysInMonth(year, month)))) {
    throw new Error('Enter a valid ' + name + '.')
  }
  if (draft > localDateString().slice(0, draft.length)) {
    throw new Error('The ' + name + ' must be today or earlier.')
  }
  return { purchase_year: year, purchase_month: month, purchase_day: day }
}

export function formatPurchaseDate({ purchase_year: year, purchase_month: month, purchase_day: day }: PurchaseParts) {
  if (!year) return null
  if (!month) return String(year)
  if (!day) return monthNames[month - 1] + ' ' + year
  return formatDate(dateString(year, month, day))
}

function formatEntry(raw: string) {
  return raw.normalize('NFKC').trim()
    .replace(/^(\d{4})(?=\d)/, '$1-')
    .replace(/^(\d{4}-\d{2})(?=\d)/, '$1-')
    .replace(/^(\d{4}(?:-\d{2})?)-$/, '$1')
}

function updateEntry(event: ChangeEvent<HTMLInputElement>, onChange: (value: string) => void) {
  const input = event.currentTarget
  const raw = input.value
  const next = formatEntry(raw)
  if (next !== raw) {
    const caret = input.selectionStart ?? raw.length
    const prefix = raw.slice(0, caret).normalize('NFKC').trimStart()
    let position = formatEntry(prefix).length
    const inputType = (event.nativeEvent as InputEvent).inputType
    if (next[position] === '-' && (prefix.endsWith('-') || inputType === 'deleteContentForward')) position++
    input.value = next
    input.setSelectionRange(position, position)
  }
  onChange(next)
}

function PurchaseCalendar({ initial, onPick, onClose }: {
  initial: PurchaseParts
  onPick: (value: string) => void
  onClose: () => void
}) {
  const now = new Date()
  const today = localDateString(now)
  const currentYear = now.getFullYear()
  const currentMonth = now.getMonth() + 1
  const selected = initial.purchase_day === null ? '' : purchaseDraft(initial)
  const [yearText, setYearText] = useState(String(initial.purchase_year ?? currentYear))
  const [month, setMonth] = useState(initial.purchase_month ?? (initial.purchase_year ? 1 : currentMonth))
  const year = Number(yearText)
  const validYear = /^\d{1,4}$/.test(yearText) && year >= 1 && year <= currentYear
  const lastMonth = year === currentYear ? currentMonth : 12
  const shownMonth = Math.min(month, lastMonth)
  const firstWeekday = validYear ? new Date(dateString(year, shownMonth, 1) + 'T00:00:00Z').getUTCDay() : 0
  const dayCount = validYear ? daysInMonth(year, shownMonth) : 0

  function moveMonth(direction: -1 | 1) {
    const next = shownMonth + direction
    if (next === 0 || next === 13) {
      setYearText(String(year + direction))
      setMonth(next === 0 ? 12 : 1)
    } else {
      setMonth(next)
    }
  }

  return (
    <Sheet title="Choose a date" onClose={onClose}>
      <div className="purchase-calendar">
        <div className="purchase-calendar-nav">
          <button type="button" className="icon-button" aria-label="Previous month"
            disabled={!validYear || (year === 1 && shownMonth === 1)} onClick={() => moveMonth(-1)}>
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <select aria-label="Calendar month" value={shownMonth} onChange={(event) => setMonth(Number(event.target.value))}>
            {monthNames.map((name, index) => (
              <option key={index} value={index + 1} disabled={index + 1 > lastMonth}>{name}</option>
            ))}
          </select>
          <input type="text" inputMode="numeric" aria-label="Calendar year" maxLength={4}
            value={yearText} onChange={(event) => setYearText(event.target.value.replace(/\D/g, ''))}
            onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} />
          <button type="button" className="icon-button" aria-label="Next month"
            disabled={!validYear || (year === currentYear && shownMonth === currentMonth)} onClick={() => moveMonth(1)}>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
        {validYear ? (
          <div className="purchase-calendar-grid" role="group" aria-label={monthNames[shownMonth - 1] + ' ' + year}>
            {weekdays.map((name, index) => <span key={index} aria-hidden="true" className="purchase-weekday">{name}</span>)}
            {Array.from({ length: firstWeekday }, (_, offset) => <span key={'empty-' + offset} aria-hidden="true" />)}
            {Array.from({ length: dayCount }, (_, index) => {
              const day = index + 1
              const date = dateString(year, shownMonth, day)
              return <button type="button" className="purchase-calendar-day" key={date}
                aria-label={formatDate(date)} aria-pressed={selected === date}
                aria-current={date === today ? 'date' : undefined}
                disabled={date > today} onClick={() => onPick(date)}>{day}</button>
            })}
          </div>
        ) : <p className="muted">Enter a year from 1 to {currentYear}.</p>}
      </div>
    </Sheet>
  )
}

export function PurchaseInput({ value, onChange, label = 'Purchase date' }: {
  value: string
  label?: string
  onChange: (value: string) => void
}) {
  const fieldId = useId()
  const hintId = useId()
  const [calendar, setCalendar] = useState<PurchaseParts | null>(null)

  function openCalendar() {
    try {
      setCalendar(readPurchaseDraft(value, label))
    } catch {
      setCalendar(unknown)
    }
  }

  return (
    <div className="purchase-date-field">
      <div className="purchase-date-label">
        <label htmlFor={fieldId}>{label}</label>
        <span aria-hidden="true">Optional</span>
      </div>
      <div className="purchase-date-entry">
        <input id={fieldId} type="text" inputMode="numeric" autoComplete="off" spellCheck={false}
          placeholder="YYYY-MM-DD" aria-describedby={hintId} value={value}
          onChange={(event) => updateEntry(event, onChange)} />
        <button type="button" className="icon-button purchase-date-calendar"
          aria-label={label === 'Purchase date' ? 'Open calendar' : 'Open calendar for ' + label.toLowerCase()}
          aria-haspopup="dialog" onClick={openCalendar}><CalendarDays size={19} aria-hidden="true" /></button>
        <button type="button" className="purchase-date-today" onClick={() => onChange(localDateString())}>Today</button>
      </div>
      <div className="purchase-date-hint">
        <p className="muted" id={hintId}>Enter as much as you remember.</p>
        {value && <button type="button" className="quiet purchase-date-clear" aria-label={'Clear ' + label.toLowerCase()}
          onClick={() => onChange('')}>Clear</button>}
      </div>
      {calendar && <PurchaseCalendar initial={calendar} onClose={() => setCalendar(null)}
        onPick={(date) => { onChange(date); setCalendar(null) }} />}
    </div>
  )
}
