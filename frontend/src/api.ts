export const purposes = ['Life', 'Work', 'Growth', 'Fun'] as const
export const conditions = ['Like new', 'Good', 'Fair', 'Needs repair', 'Broken'] as const
export const frequencies = ['Daily', 'Weekly', 'Monthly', 'Rarely', 'Never'] as const
export const statusOptions = [
  { value: 'Keep', label: 'Keep' },
  { value: 'Underused', label: 'Underused' },
  { value: 'To sell', label: 'To sell' },
  { value: 'Sold', label: 'Sold' },
  { value: 'Needs repair', label: 'Needs repair' },
  { value: 'Donated', label: 'Donated / discarded' },
] as const
export const decisions = ['Waiting', 'Approved', 'Skipped', 'Purchased'] as const

export type Purpose = typeof purposes[number]
export type Condition = typeof conditions[number]
export type Frequency = typeof frequencies[number]
export type Status = typeof statusOptions[number]['value'] | 'Discarded'
export type Decision = typeof decisions[number]
export type Theme = 'system' | 'light' | 'dark'

export function statusLabel(status: Status) {
  const value = status === 'Discarded' ? 'Donated' : status
  return statusOptions.find((option) => option.value === value)?.label ?? status
}

export interface ItemInput {
  name: string
  category: string
  purpose: Purpose
  purchase_price: number | null
  purchase_year: number | null
  purchase_month: number | null
  purchase_day: number | null
  purchase_url: string | null
  condition: Condition | null
  estimated_resale_price: number | null
  actual_selling_price: number | null
  estimated_repair_cost: number | null
  sold_year: number | null
  sold_month: number | null
  sold_day: number | null
  use_frequency: Frequency | null
  status: Status
  notes: string | null
  part_number: string | null
  tags: string[]
}

export interface Item extends ItemInput {
  id: string
  cover_id: string | null
  cost_per_month: { amount: number; approximate: boolean } | null
  net_item_cost: number | null
  created_at: string
  updated_at: string
}

export interface TagInfo {
  name: string
  pinned: boolean
  item_count: number
  owned_count: number
}

export interface WishlistInput {
  name: string
  category: string
  purpose: Purpose
  estimated_price: number | null
  existing_alternative: string | null
  reason_for_buying: string | null
  decision: Decision
  product_url: string | null
}

export interface WishlistItem extends WishlistInput {
  id: string
  date_added: string
  review_date: string
  inventory_item_id: string | null
}

export interface Spending {
  label: string
  total: number
}

export interface GroupedSpending extends Spending {
  items: number
  missing_prices: number
}

export interface YearSpending {
  year: number | null
  total: number
  items: number
  missing_prices: number
}

export interface MonthSpending {
  month: string
  total: number
  items: number
  missing_prices: number
}

export interface Dashboard {
  owned_items: number
  financial_summary: {
    historical_purchase_cost: number | null
    actual_sale_proceeds: number | null
    net_spending: number | null
    missing_purchase_prices: number
    missing_selling_prices: number
  }
  known_purchase_cost: number
  spending_by_purpose: Spending[]
  spending_by_category: Spending[]
  spending_by_tag: GroupedSpending[]
  spending_by_year: YearSpending[]
  monthly_purchases: MonthSpending[]
  purchase_history_by_category: GroupedSpending[]
  planned_wishlist: { items: number; estimated_total: number | null }
  recently_purchased: Item[]
  monthly_cost_items: Item[]
  missing_prices: number
  items_for_sale: number
  sale_items: Item[]
  estimated_resale_value: number
  missing_expected_sale_prices: number
  recently_added: Item[]
}

const currency = new Intl.NumberFormat('en-JP', { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 })
const calendar = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

export function yen(amount: number) {
  return currency.format(amount)
}

export function formatDate(value: string) {
  const date = new Date(value.length === 10 ? value + 'T00:00:00' : value)
  return calendar.format(date)
}

export function optionalInteger(value: string, label = 'price') {
  const clean = value.trim()
  if (!clean) return null
  const number = Number(clean)
  if (!/^\d+$/.test(clean) || !Number.isSafeInteger(number)) {
    throw new Error('Enter a whole number for ' + label + ' or leave the field blank.')
  }
  return number
}

export function optionalWebLink(value: string) {
  const clean = value.trim()
  if (!clean) return null
  if (!/^https?:\/\//i.test(clean)) throw new Error('Enter a link starting with https:// or http://.')
  let link: URL
  try {
    link = new URL(clean)
  } catch {
    throw new Error('Enter a valid web link.')
  }
  if (link.username || link.password) throw new Error('Enter a link without login credentials.')
  return clean
}

export function newId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

function errorMessage(detail: unknown, status: number): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    const errors = detail.flatMap((field: { loc?: string[]; msg?: string } | null) => {
      if (!field?.msg) return []
      const name = field.loc?.slice(1).join(' ').replaceAll('_', ' ')
      return name ? [name + ': ' + field.msg] : [field.msg]
    })
    if (errors.length) return errors.join(' ')
  }
  if (status >= 500) return 'The Inventory server returned an error. Please try again.'
  return 'The request could not be completed. Please check your input and try again.'
}

const connectionError = 'Can’t reach Inventory. Check your connection and try again.'

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  headers.set('Accept', 'application/json')
  let response: Response
  try {
    response = await fetch('/api' + path, { ...init, cache: 'no-store', headers })
  } catch (error) {
    if (init.signal?.aborted) throw error
    throw new Error(connectionError)
  }
  if ([502, 503, 504].includes(response.status)) throw new Error(connectionError)
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { detail?: unknown } | null
    throw new ApiError(errorMessage(payload?.detail, response.status), response.status)
  }
  if (response.status === 204) return undefined as T
  try {
    return await response.json() as T
  } catch {
    throw new Error('The Inventory server returned an unexpected response. Please try again.')
  }
}
