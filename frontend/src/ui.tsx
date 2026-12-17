import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { CircleAlert, Plus, X } from 'lucide-react'
import { purposes, request, type Purpose } from './api'

export function useResource<T>(path: string, refresh: number, enabled = true) {
  const [snapshot, setSnapshot] = useState<{ path: string; data?: T; error: string; loading: boolean }>()

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    setSnapshot((previous) => ({
      path, data: previous?.path === path ? previous.data : undefined, error: '', loading: true,
    }))
    request<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setSnapshot({ path, data, error: '', loading: false })
      })
      .catch((failure: Error) => {
        if (!controller.signal.aborted) setSnapshot((previous) => ({
          path, data: previous?.path === path ? previous.data : undefined, error: failure.message, loading: false,
        }))
      })
    return () => controller.abort()
  }, [path, refresh, enabled])

  if (!enabled) return { data: undefined, error: '', loading: false }
  return snapshot?.path === path ? snapshot : { data: undefined, error: '', loading: true }
}

export function useAction() {
  const inProgress = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<void>) {
    if (inProgress.current) return
    inProgress.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Something went wrong. Please try again.')
    } finally {
      inProgress.current = false
      setBusy(false)
    }
  }
  return { busy, error, run }
}

export function Sheet({ title, children, onClose, locked = false }: {
  title: string
  children: ReactNode
  onClose: () => void
  locked?: boolean
}) {
  const titleId = useId()
  const reference = useRef<HTMLDialogElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const element = reference.current
    if (!element) return
    element.showModal()
    const initial = element.querySelector<HTMLElement>('[data-initial-focus]') ?? titleRef.current
    initial?.focus()
    return () => { element.close() }
  }, [])

  return (
    <dialog ref={reference} className="sheet" aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); event.stopPropagation(); if (!locked) onClose() }}
      onClick={(event) => { if (!locked && event.target === event.currentTarget) onClose() }}>
      <div className="sheet-body">
        <div className="sheet-head">
          <h2 id={titleId} tabIndex={-1} ref={titleRef}>{title}</h2>
          <button type="button" className="icon-button" aria-label="Close" disabled={locked} onClick={onClose}><X size={21} /></button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function InlineError({ message }: { message: string }) {
  return message && <p className="inline-error" role="alert"><CircleAlert size={17} />{message}</p>
}

export function Empty({ icon, title, children, add }: {
  icon: ReactNode
  title: string
  children?: ReactNode
  add?: () => void
}) {
  return (
    <div className="empty">
      <span className="empty-icon">{icon}</span><h3>{title}</h3>
      {children && <p className="muted">{children}</p>}
      {add && <button className="button button-secondary" onClick={add}><Plus size={17} /> Add an item</button>}
    </div>
  )
}

export function CategoryInput({ value, setValue, categories }: {
  value: string
  setValue: (value: string) => void
  categories: string[]
}) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>Category</label>
      <select id={id} value={value} onChange={(event) => setValue(event.target.value)} required>
        <option value="" disabled>Select a category</option>
        {value && !categories.includes(value) && <option value={value}>{value}</option>}
        {categories.map((category) => <option key={category}>{category}</option>)}
      </select>
    </div>
  )
}

export function PurposeInput({ value, setValue }: { value: Purpose | ''; setValue: (value: Purpose) => void }) {
  return (
    <fieldset className="purpose-field"><legend>Purpose</legend>
      <div className="purpose-choices">
        {purposes.map((purpose) => (
          <label className="purpose-choice" data-purpose={purpose.toLowerCase()} key={purpose}>
            <input type="radio" name="purpose" required checked={value === purpose} onChange={() => setValue(purpose)} />
            <span>{purpose}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function PriceInput({ label, value, setValue }: { label: string; value: string; setValue: (value: string) => void }) {
  return (
    <label className="field">
      <span>{label} <span className="field-optional">Optional</span></span>
      <span className="input-prefix"><span aria-hidden="true">¥</span>
        <input inputMode="numeric" placeholder="Unknown" value={value} onChange={(event) => setValue(event.target.value)} />
      </span>
    </label>
  )
}

export function DeleteControl({ entity, busy, onDelete }: { entity: string; busy: boolean; onDelete: () => void }) {
  const [confirming, setConfirming] = useState(false)
  return confirming ? (
    <div className="delete-confirmation">
      <p>Delete this {entity}? This action is permanent.</p>
      <div className="row-actions">
        <button className="button button-secondary" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
        <button className="button button-danger" disabled={busy} onClick={onDelete}>{busy ? 'Deleting…' : 'Delete'}</button>
      </div>
    </div>
  ) : (
    <button className="button button-destructive-text" disabled={busy} onClick={() => setConfirming(true)}>Delete {entity}</button>
  )
}
