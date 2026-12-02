import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useUi } from '@/context/UiContext'
import { coverFilename, saveCoverImage } from '@/lib/cover'
import { mediaUrl } from '@/lib/utils'

export function useCoverActions(title: string, coverUrl: string | null | undefined, thumbUrl: string | null | undefined) {
  const ui = useUi()
  const url = mediaUrl(coverUrl) || thumbUrl || null
  const [open, setOpen] = useState(false)

  async function save() {
    if (!url) {
      ui.toast('Este conteúdo ainda não tem capa.')
      return
    }
    const result = await saveCoverImage(url, coverFilename(title, url))
    if (result === 'opened') ui.toast('Abri a capa. Segure a imagem para salvar.')
    else if (result === 'downloaded') ui.toast('Capa baixada.')
    else ui.toast('Capa pronta para salvar.')
  }

  const viewer = url && open ? (
    <CoverViewer url={url} title={title} onClose={() => setOpen(false)} onSave={() => void save()} />
  ) : null

  return {
    url,
    openViewer: () => { if (url) setOpen(true) },
    save,
    viewer,
  }
}

function CoverViewer({
  url,
  title,
  onClose,
  onSave,
}: {
  url: string
  title: string
  onClose: () => void
  onSave: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const node = ref.current
    if (!node) return
    if (!node.open) node.showModal()
    function onCancel(event: Event) {
      event.preventDefault()
      onClose()
    }
    node.addEventListener('cancel', onCancel)
    return () => {
      node.removeEventListener('cancel', onCancel)
      if (node.open) node.close()
    }
  }, [onClose])

  return createPortal(
    <dialog
      ref={ref}
      className="cover-viewer"
      aria-label="Capa"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <img src={url} alt={title} />
      <div className="cover-viewer-actions">
        <button type="button" className="nx" onClick={onSave}>Salvar</button>
        <button type="button" className="btn" onClick={onClose}>Fechar</button>
      </div>
    </dialog>,
    document.body,
  )
}
