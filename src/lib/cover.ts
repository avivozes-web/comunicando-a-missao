export function coverFilename(title: string, url: string): string {
  const extMatch = url.split('?')[0].match(/\.(jpe?g|png|webp|gif|heic)$/i)
  const ext = (extMatch?.[1] || 'jpg').toLowerCase().replace('jpeg', 'jpg')
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .toLowerCase() || 'capa'
  return `capa-${slug}.${ext}`
}

export async function saveCoverImage(url: string, filename: string): Promise<'shared' | 'downloaded' | 'opened'> {
  try {
    const response = await fetch(url, { mode: 'cors' })
    if (!response.ok) throw new Error('fetch failed')
    const blob = await response.blob()
    const file = new File([blob], filename, { type: blob.type || 'image/jpeg' })
    const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean }
    if (typeof nav.share === 'function' && typeof nav.canShare === 'function') {
      try {
        if (nav.canShare({ files: [file] })) {
          await nav.share({ files: [file], title: filename })
          return 'shared'
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return 'shared'
      }
    }
    const objectUrl = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = filename
    anchor.rel = 'noopener'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 2000)
    return 'downloaded'
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer')
    return 'opened'
  }
}
