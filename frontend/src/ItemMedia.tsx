import { useId, useState, type ChangeEvent, type ReactNode } from 'react'
import { Camera, FileText, ImagePlus, Paperclip, Trash2 } from 'lucide-react'
import { request, type Item } from './api'
import { InlineError, useAction, useResource } from './ui'

type MediaKind = 'cover' | 'document'
type Media = { id: string; kind: MediaKind; filename: string }

const photoTypes = 'image/*,.heic,.heif'

function FilePicker({ accept, capture, disabled, children, onSelect }: {
  accept: string
  capture?: 'environment'
  disabled: boolean
  children: ReactNode
  onSelect: (event: ChangeEvent<HTMLInputElement>) => void
}) {
  return (
    <label className="button button-secondary item-media-picker">
      {children}
      <input className="sr-only" type="file" accept={accept} capture={capture} disabled={disabled} onChange={onSelect} />
    </label>
  )
}

export default function ItemMedia({ item, onChanged }: { item: Item; onChanged: () => void }) {
  const coverHeading = useId()
  const docsHeading = useId()
  const [revision, setRevision] = useState(0)
  const itemPath = '/items/' + item.id
  const mediaPath = itemPath + '/media'
  const files = useResource<Media[]>(mediaPath, revision)
  const { busy, error, run } = useAction()
  const coverId = files.data ? files.data.find((file) => file.kind === 'cover')?.id : item.cover_id
  const docs = files.data?.filter((file) => file.kind === 'document') ?? []
  const url = (id: string) => '/api' + mediaPath + '/' + id

  function reload() {
    setRevision((value) => value + 1)
  }

  function changed() {
    reload()
    onChanged()
  }

  function upload(event: ChangeEvent<HTMLInputElement>, kind: MediaKind) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    void run(async () => {
      const destination = itemPath + (kind === 'cover' ? '/cover' : '/documents')
      await request(destination + '?filename=' + encodeURIComponent(file.name), {
        method: kind === 'cover' ? 'PUT' : 'POST',
        body: file,
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
      })
      changed()
    })
  }

  function remove(id: string, label: string) {
    if (!window.confirm('Remove ' + label + '?')) return
    void run(async () => {
      await request<void>(mediaPath + '/' + id, { method: 'DELETE' })
      changed()
    })
  }

  return (
    <div className="stack item-media">
      <section className="item-media-section" aria-labelledby={coverHeading}>
        <h3 className="section-title" id={coverHeading}>Cover photo</h3>
        {coverId && <img className="item-cover-photo" src={url(coverId)} alt={'Cover photo for ' + item.name} />}
        <div className="item-media-actions">
          <FilePicker accept={photoTypes} disabled={busy} onSelect={(event) => upload(event, 'cover')}>
            <ImagePlus size={17} aria-hidden="true" /> {coverId ? 'Replace photo' : 'Choose photo'}
          </FilePicker>
          <FilePicker accept={photoTypes} capture="environment" disabled={busy} onSelect={(event) => upload(event, 'cover')}>
            <Camera size={17} aria-hidden="true" /> Take photo
          </FilePicker>
          {coverId && (
            <button type="button" className="icon-button" aria-label="Remove cover photo" disabled={busy}
              onClick={() => remove(coverId, 'the cover photo')}><Trash2 size={17} aria-hidden="true" /></button>
          )}
        </div>
      </section>
      <section className="item-media-section" aria-labelledby={docsHeading}>
        <h3 className="section-title" id={docsHeading}>Tech docs</h3>
        {docs.length > 0 && <ul className="item-media-docs">
          {docs.map((doc) => <li className="item-media-doc" key={doc.id}>
            <a className="item-media-link" href={url(doc.id)} target="_blank" rel="noreferrer">
              <FileText size={17} aria-hidden="true" />{doc.filename}
            </a>
            <button type="button" className="icon-button" aria-label={'Remove ' + doc.filename} disabled={busy}
              onClick={() => remove(doc.id, '“' + doc.filename + '”')}><Trash2 size={17} aria-hidden="true" /></button>
          </li>)}
        </ul>}
        <div className="item-media-actions">
          <FilePicker accept={'application/pdf,.pdf,' + photoTypes} disabled={busy} onSelect={(event) => upload(event, 'document')}>
            <Paperclip size={17} aria-hidden="true" /> Add document
          </FilePicker>
        </div>
      </section>
      {busy && <p className="muted" role="status">Updating attachments…</p>}
      <InlineError message={error || files.error} />
      {files.error && <button className="quiet" type="button" onClick={reload}>Retry loading attachments</button>}
    </div>
  )
}
