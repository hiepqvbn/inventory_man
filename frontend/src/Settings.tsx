import { useState, type ChangeEvent, type FormEvent } from 'react'
import { ArrowLeft, ChevronRight, Download, Pencil, Plus, Tags, Trash2, Upload } from 'lucide-react'
import { request, yen, type ItemInput, type Theme } from './api'
import './settings.css'

type SettingsProps = {
  categories: string[]
  theme: Theme
  setTheme: (value: Theme) => void
  onChange: () => void
  onBack: () => void
  notify: (message: string) => void
}

type PreviewRow = {
  row: number
  name: string | null
  status: 'valid' | 'invalid' | 'duplicate'
  errors: string[]
  item: Pick<ItemInput, 'category' | 'purpose' | 'purchase_price'> | null
}

type Preview = {
  rows: PreviewRow[]
  counts: { valid: number; invalid: number; duplicate: number }
  fingerprint: string
}

const rowLabels = { valid: 'Ready', invalid: 'Invalid', duplicate: 'Possible duplicate' }

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

export default function Settings({ categories, theme, setTheme, onChange, onBack, notify }: SettingsProps) {
  const [editing, setEditing] = useState<string | null>(null)
  const [categoryName, setCategoryName] = useState('')
  const [categoryError, setCategoryError] = useState('')
  const [categoryBusy, setCategoryBusy] = useState(false)

  function beginCategory(name: string) {
    setCategoryName(name)
    setEditing(name)
    setCategoryError('')
  }

  async function saveCategory(event: FormEvent) {
    event.preventDefault()
    if (categoryBusy || editing === null || !categoryName.trim()) return
    setCategoryBusy(true)
    setCategoryError('')
    try {
      await request(editing ? '/categories/' + encodeURIComponent(editing) : '/categories', {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify({ name: categoryName.trim() }),
      })
      onChange()
      notify(editing ? 'Category updated' : 'Category added')
      setEditing(null)
    } catch (error) {
      setCategoryError(errorMessage(error))
    } finally {
      setCategoryBusy(false)
    }
  }

  async function deleteCategory(name: string) {
    if (categoryBusy || !window.confirm('Delete the category “' + name + '”?')) return
    setCategoryBusy(true)
    setCategoryError('')
    try {
      await request('/categories/' + encodeURIComponent(name), { method: 'DELETE' })
      onChange()
      notify('Category deleted')
    } catch (error) {
      setCategoryError(errorMessage(error))
    } finally {
      setCategoryBusy(false)
    }
  }

  return (
    <div className="settings-page">
      <button className="button button-secondary settings-back" type="button" onClick={onBack}>
        <ArrowLeft size={17} aria-hidden="true" /> Back
      </button>
      <header className="page-head"><h1>Settings</h1></header>

      <section className="settings-section" aria-labelledby="appearance-heading">
        <h2 className="section-title" id="appearance-heading">Appearance</h2>
        <div className="settings-theme" role="group" aria-label="Color theme">
          {(['system', 'light', 'dark'] as const).map((choice) => (
            <button className="button button-secondary" key={choice} type="button" aria-pressed={theme === choice}
              onClick={() => setTheme(choice)}>
              {choice[0].toUpperCase() + choice.slice(1)}
            </button>
          ))}
        </div>
      </section>

      <a className="button button-secondary settings-tag-link" href="#tags">
        <Tags size={18} aria-hidden="true" /> Tag Management <ChevronRight size={16} aria-hidden="true" />
      </a>

      <section className="settings-section" aria-labelledby="categories-heading">
        <div className="settings-section-heading">
          <h2 className="section-title" id="categories-heading">Categories</h2>
          <button className="button button-secondary" type="button" onClick={() => beginCategory('')} disabled={categoryBusy}>
            <Plus size={17} aria-hidden="true" /> New category
          </button>
        </div>
        {editing !== null && (
          <form className="settings-category-form" onSubmit={saveCategory}>
            <label className="field">
              <span>{editing ? 'Rename ' + editing : 'Category name'}</span>
              <input autoFocus value={categoryName} maxLength={80} required
                onChange={(event) => setCategoryName(event.target.value)} disabled={categoryBusy} />
            </label>
            <div className="row-actions">
              <button className="button button-secondary" type="button" disabled={categoryBusy}
                onClick={() => { setEditing(null); setCategoryError('') }}>Cancel</button>
              <button className="button button-primary" disabled={categoryBusy || !categoryName.trim()} type="submit">
                {categoryBusy ? 'Saving…' : 'Save category'}
              </button>
            </div>
          </form>
        )}
        {categoryError && <p className="inline-error" role="alert">{categoryError}</p>}
        <ul className="settings-category-list">
          {categories.map((name) => (
            <li key={name}>
              <span>{name}</span>
              <button className="icon-button" type="button" aria-label={'Rename ' + name}
                onClick={() => beginCategory(name)} disabled={categoryBusy}><Pencil size={17} aria-hidden="true" /></button>
              <button className="icon-button" type="button" aria-label={'Delete ' + name}
                onClick={() => void deleteCategory(name)} disabled={categoryBusy}><Trash2 size={17} aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      </section>

      <DataSettings onChange={onChange} notify={notify} />
    </div>
  )
}

function DataSettings({ onChange, notify }: Pick<SettingsProps, 'onChange' | 'notify'>) {
  const [csv, setCsv] = useState('')
  const [fileName, setFileName] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [included, setIncluded] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [dataError, setDataError] = useState('')
  const importCount = (preview?.counts.valid ?? 0) + included.length

  async function previewFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || busy) return
    setBusy(true)
    setDataError('')
    setPreview(null)
    setIncluded([])
    setFileName(file.name)
    try {
      const text = await file.text()
      setCsv(text)
      setPreview(await request<Preview>('/csv/preview', { method: 'POST', body: JSON.stringify({ csv: text }) }))
    } catch (error) {
      setDataError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function importFile() {
    if (!preview || !importCount || busy) return
    setBusy(true)
    setDataError('')
    try {
      const result = await request<{ imported: number; skipped: number }>('/csv/import', {
        method: 'POST',
        body: JSON.stringify({ csv, fingerprint: preview.fingerprint, confirm: true, include_duplicates: included }),
      })
      setCsv('')
      setFileName('')
      setPreview(null)
      setIncluded([])
      onChange()
      notify(result.imported + ' imported' + (result.skipped ? ', ' + result.skipped + ' skipped' : ''))
    } catch (error) {
      setDataError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="settings-section" aria-labelledby="data-heading">
      <h2 className="section-title" id="data-heading">Data</h2>
      <div className="settings-data-actions">
        <label className="settings-file button button-secondary">
          <Upload size={17} aria-hidden="true" />
          <span>{busy && !preview ? 'Reading…' : 'Preview CSV import'}</span>
          <input type="file" accept=".csv,text/csv" aria-label="Choose CSV file" disabled={busy}
            onChange={(event) => void previewFile(event)} />
        </label>
        <a className="button button-secondary" href="/api/csv/export" download>
          <Download size={17} aria-hidden="true" /> Export CSV
        </a>
        <a className="button button-secondary" href="/api/backup" download>
          <Download size={17} aria-hidden="true" /> Download SQLite backup
        </a>
      </div>
      {dataError && <p className="inline-error" role="alert">{dataError}</p>}
      {preview && (
        <div className="settings-preview">
          <h3>Import preview</h3>
          <p className="muted settings-file-name">{fileName}</p>
          <p>{preview.counts.valid} ready · {preview.counts.invalid} invalid · {preview.counts.duplicate} possible duplicates</p>
          <ol className="settings-preview-rows">
            {preview.rows.map((row) => (
              <li key={row.row}>
                <div><strong>Row {row.row}{row.name && ' · ' + row.name}</strong><span>{rowLabels[row.status]}</span></div>
                {row.item && <p className="muted">{row.item.category} · {row.item.purpose} · {row.item.purchase_price === null ? 'Unknown price' : yen(row.item.purchase_price)}</p>}
                {row.errors.map((message) => <p className="muted" key={message}>{message}</p>)}
                {row.status === 'duplicate' && (
                  <label className="settings-duplicate">
                    <input type="checkbox" disabled={busy} checked={included.includes(row.row)}
                      onChange={(event) => setIncluded((before) => event.target.checked
                        ? [...before, row.row] : before.filter((number) => number !== row.row))} />
                    Include this row
                  </label>
                )}
              </li>
            ))}
          </ol>
          <button className="button button-primary" type="button" onClick={() => void importFile()} disabled={busy || !importCount}>
            {busy ? 'Importing…' : 'Import ' + importCount + (importCount === 1 ? ' row' : ' rows')}
          </button>
        </div>
      )}
    </section>
  )
}
