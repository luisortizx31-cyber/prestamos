import { useEffect, useRef, useState } from 'react'

// Antes de subir las fotos de un documento (DNI, brevete, SOAT…), se
// pueden enderezar y recortar una por una (pedido del usuario,
// 2026-10-15): girar de a 90° si salió acostada, y recortar con un
// rectángulo libre - no cuadrado como la foto de perfil - para dejar
// solo el documento, sin la mesa alrededor.
//
// `archivos`: las fotos elegidas. `onListo(fotos)` recibe las fotos ya
// editadas (File JPEG); `onCancelar` cierra sin subir nada.
const LADO_MAXIMO = 2400 // px; más que esto no hace falta y gasta memoria
const MINIMO = 0.08 // tamaño mínimo del recorte (8% de la foto)

function limitar(v, min, max) {
  return Math.min(max, Math.max(min, v))
}

// Dibuja la foto girada `grados` (0, 90, 180, 270) en un canvas.
function girada(bitmap, grados) {
  const escala = Math.min(1, LADO_MAXIMO / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * escala)
  const h = Math.round(bitmap.height * escala)
  const deLado = grados % 180 !== 0
  const canvas = document.createElement('canvas')
  canvas.width = deLado ? h : w
  canvas.height = deLado ? w : h
  const ctx = canvas.getContext('2d')
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((grados * Math.PI) / 180)
  ctx.drawImage(bitmap, -w / 2, -h / 2, w, h)
  return canvas
}

export function EditorFotosDocumento({ archivos, onListo, onCancelar }) {
  const [indice, setIndice] = useState(0)
  const [bitmap, setBitmap] = useState(null)
  const [grados, setGrados] = useState(0)
  const [vista, setVista] = useState(null) // { url, canvas }
  const [recorte, setRecorte] = useState({ x: 0, y: 0, w: 1, h: 1 }) // fracciones de la foto girada
  const [listas, setListas] = useState([])
  const [error, setError] = useState(null)
  const marcoRef = useRef(null)
  const gesto = useRef(null)

  // Carga la foto actual (createImageBitmap ya la endereza según la
  // orientación que guarda el celular en la foto).
  useEffect(() => {
    let cancelado = false
    createImageBitmap(archivos[indice])
      .then((b) => {
        if (cancelado) return b.close()
        setBitmap(b)
        setGrados(0)
        setRecorte({ x: 0, y: 0, w: 1, h: 1 })
      })
      .catch((err) => {
        console.error('[EditorFotosDocumento] abrir', err)
        if (!cancelado) setError('No se pudo abrir esa foto.')
      })
    return () => {
      cancelado = true
    }
  }, [archivos, indice])

  useEffect(() => {
    if (!bitmap) return
    const canvas = girada(bitmap, grados)
    let url = null
    let cancelado = false
    canvas.toBlob((b) => {
      if (cancelado || !b) return
      url = URL.createObjectURL(b)
      setVista({ url, canvas })
    }, 'image/jpeg', 0.85)
    return () => {
      cancelado = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [bitmap, grados])

  // Mientras está abierto, la página de atrás no se mueve.
  useEffect(() => {
    const anterior = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = anterior
    }
  }, [])

  function girar(delta) {
    setGrados((g) => (g + delta + 360) % 360)
    setRecorte({ x: 0, y: 0, w: 1, h: 1 })
  }

  function puntoRelativo(e) {
    const r = marcoRef.current.getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }

  function empezar(tipo, e) {
    e.preventDefault()
    e.stopPropagation()
    marcoRef.current.setPointerCapture?.(e.pointerId)
    gesto.current = { tipo, inicio: puntoRelativo(e), rect: recorte }
  }

  function mover(e) {
    const g = gesto.current
    if (!g) return
    const p = puntoRelativo(e)
    const dx = p.x - g.inicio.x
    const dy = p.y - g.inicio.y
    let { x, y, w, h } = g.rect
    if (g.tipo === 'mover') {
      x = limitar(x + dx, 0, 1 - w)
      y = limitar(y + dy, 0, 1 - h)
    } else {
      let x2 = x + w
      let y2 = y + h
      if (g.tipo.includes('n')) y = limitar(y + dy, 0, y2 - MINIMO)
      if (g.tipo.includes('s')) y2 = limitar(y2 + dy, y + MINIMO, 1)
      if (g.tipo.includes('w')) x = limitar(x + dx, 0, x2 - MINIMO)
      if (g.tipo.includes('e')) x2 = limitar(x2 + dx, x + MINIMO, 1)
      w = x2 - x
      h = y2 - y
    }
    setRecorte({ x, y, w, h })
  }

  function soltar() {
    gesto.current = null
  }

  async function usarEsta() {
    const c = vista.canvas
    const sx = Math.round(recorte.x * c.width)
    const sy = Math.round(recorte.y * c.height)
    const sw = Math.max(1, Math.round(recorte.w * c.width))
    const sh = Math.max(1, Math.round(recorte.h * c.height))
    const salida = document.createElement('canvas')
    salida.width = sw
    salida.height = sh
    salida.getContext('2d').drawImage(c, sx, sy, sw, sh, 0, 0, sw, sh)
    const blob = await new Promise((r) => salida.toBlob(r, 'image/jpeg', 0.92))
    const nuevas = [...listas, new File([blob], `hoja-${indice + 1}.jpg`, { type: 'image/jpeg' })]
    bitmap?.close()
    setVista(null)
    if (indice + 1 < archivos.length) {
      setListas(nuevas)
      setIndice(indice + 1)
    } else {
      onListo(nuevas)
    }
  }

  const esquinas = [
    ['nw', 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize'],
    ['ne', 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize'],
    ['sw', 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize'],
    ['se', 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize'],
  ]

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-ink/95 text-white" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between px-4 py-3">
        <p className="text-sm font-bold">
          Foto {indice + 1} de {archivos.length}
        </p>
        <button type="button" onClick={onCancelar} className="rounded-lg border border-white/30 px-3 py-1.5 text-xs font-semibold">
          Cancelar
        </button>
      </div>
      <p className="px-4 text-xs text-white/70">Gírala si salió acostada y mueve las esquinas para dejar solo el documento.</p>

      <div className="flex min-h-0 flex-1 items-center justify-center p-4">
        {error ? (
          <p className="text-sm text-white/80">{error}</p>
        ) : !vista ? (
          <p className="text-sm text-white/70">Abriendo foto…</p>
        ) : (
          <div
            ref={marcoRef}
            className="relative touch-none select-none"
            onPointerMove={mover}
            onPointerUp={soltar}
            onPointerCancel={soltar}
          >
            <img src={vista.url} alt="" draggable={false} className="block max-h-[60svh] max-w-full" />
            {/* Lo que queda afuera del recorte, oscurecido. Va en su propia
                capa recortada para que las esquinas de abajo no se corten. */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <div
                className="absolute shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
                style={{ left: `${recorte.x * 100}%`, top: `${recorte.y * 100}%`, width: `${recorte.w * 100}%`, height: `${recorte.h * 100}%` }}
              />
            </div>
            <div
              className="absolute cursor-move border-2 border-white"
              style={{ left: `${recorte.x * 100}%`, top: `${recorte.y * 100}%`, width: `${recorte.w * 100}%`, height: `${recorte.h * 100}%` }}
              onPointerDown={(e) => empezar('mover', e)}
            >
              {esquinas.map(([tipo, clases]) => (
                <span
                  key={tipo}
                  onPointerDown={(e) => empezar(tipo, e)}
                  className={`absolute h-7 w-7 rounded-full border-2 border-white bg-brand shadow ${clases}`}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="grid grid-cols-3 gap-2">
          <button type="button" onClick={() => girar(-90)} disabled={!vista} className="rounded-xl border border-white/30 py-2.5 text-sm font-bold disabled:opacity-40">
            ↺ Girar
          </button>
          <button type="button" onClick={() => setRecorte({ x: 0, y: 0, w: 1, h: 1 })} disabled={!vista} className="rounded-xl border border-white/30 py-2.5 text-sm font-bold disabled:opacity-40">
            Sin recorte
          </button>
          <button type="button" onClick={() => girar(90)} disabled={!vista} className="rounded-xl border border-white/30 py-2.5 text-sm font-bold disabled:opacity-40">
            Girar ↻
          </button>
        </div>
        <button type="button" onClick={usarEsta} disabled={!vista} className="w-full rounded-xl bg-success py-3 text-base font-extrabold text-white disabled:opacity-40">
          {indice + 1 < archivos.length ? `Usar esta y seguir (${indice + 2} de ${archivos.length})` : 'Listo, usar estas fotos'}
        </button>
      </div>
    </div>
  )
}
