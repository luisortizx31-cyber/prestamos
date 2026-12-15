import { FotoPerfilCliente } from '../shared/FotoPerfilCliente'
import { subirFotoPerfilCliente } from '../../services/storageService'
import { useEffect, useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { doc, getDoc, updateDoc } from 'firebase/firestore'
import { db } from '../../config/firebase'
import { listarClientesPorComisionista } from '../../services/clientesService'
import { listarPrestamosPorComisionista } from '../../services/prestamosService'
import { EtiquetaEstadoCliente } from '../shared/EtiquetaEstadoCliente'
import {
  TIPO_CUOTA_LABELS,
  ESTADO_SOLICITUD,
  ESTADO_CLIENTE_STYLES,
  solicitudEstaAprobada,
} from '../../models/prestamo'
import { construirLinkWhatsapp } from '../../utils/whatsapp'
import { WhatsappIcon } from '../shared/WhatsappIcon'

export default function DetalleComisionista() {
  const { comisionistaId } = useParams()
  const navigate = useNavigate()
  const [comisionista, setComisionista] = useState(null)
  const [clientes, setClientes] = useState([])
  const [prestamos, setPrestamos] = useState([])
  const [totales, setTotales] = useState({ prestado: 0, seguro: 0 })
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState(null)
  const [vista, setVista] = useState('clientes') // 'clientes' | 'prestamos'

  async function cargar() {
    setCargando(true)
    setErrorCarga(null)
    try {
      const [snapComisionista, listaClientes, listaPrestamos] = await Promise.all([
        getDoc(doc(db, 'usuarios', comisionistaId)),
        listarClientesPorComisionista(comisionistaId),
        listarPrestamosPorComisionista(comisionistaId),
      ])

      if (snapComisionista.exists()) {
        setComisionista({ id: snapComisionista.id, ...snapComisionista.data() })
      }
      // Orden alfabetico: mas facil de recorrer que el orden que devuelve
      // Firestore, que no tiene relacion con cuando se registraron.
      setClientes(
        [...listaClientes].sort((a, b) =>
          (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' })
        )
      )
      setPrestamos(listaPrestamos)
      setTotales({
        prestado: listaPrestamos.reduce((acc, p) => acc + (p.montoPrestado || 0), 0),
        seguro: listaPrestamos.reduce((acc, p) => acc + (p.montoSeguro || 0), 0),
      })
    } catch (err) {
      console.error('[DetalleComisionista]', err)
      setErrorCarga(
        err.code === 'permission-denied'
          ? 'No tienes permiso para ver este comisionista.'
          : 'Ocurrio un error al cargar los datos.'
      )
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comisionistaId])

  if (cargando) {
    return (
      <div className="flex min-h-screen items-center justify-center text-ink-soft">
        Cargando...
      </div>
    )
  }

  if (errorCarga) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-danger font-medium">{errorCarga}</p>
        <button
          onClick={() => navigate(-1)}
          className="rounded-lg border border-line px-4 py-2 text-sm text-ink-soft"
        >
          ← Volver
        </button>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-paper pb-10">
      <main className="contenido-adaptable mx-auto max-w-2xl p-4 space-y-4">
        <button type="button" onClick={() => navigate(-1)} className="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-soft">← Volver</button>
        <section className="overflow-hidden rounded-3xl border border-line bg-surface shadow-sm">
          <div className="relative bg-gradient-to-br from-brand-dark via-brand to-[#0c261d] px-4 pb-14 pt-6 text-center">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-white/70">Comisionista</p>
          </div>
          <div className="relative z-10 -mt-12 flex flex-col items-center px-4 pb-4 text-center">
            {comisionista&&<FotoPerfilCliente key={comisionistaId} fotoUrl={comisionista.fotoUrl} nombre={comisionista.nombre} onGuardar={async blob=>{
              const fotoUrl=blob?await subirFotoPerfilCliente('comisionista_'+comisionistaId,blob):null
              await updateDoc(doc(db,'usuarios',comisionistaId),{fotoUrl})
              setComisionista(prev=>prev?.id===comisionistaId?{...prev,fotoUrl}:prev)
            }}/>}
            <h1 className="mt-2 break-words text-xl font-extrabold text-ink">{comisionista?.nombre || 'Sin nombre'}</h1>
            {comisionista && <span className={'mt-2 rounded-full px-2.5 py-1 text-xs font-bold ' + (comisionista.activo === false ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success')}>{comisionista.activo === false ? 'Inactivo' : 'Activo'}</span>}
          </div>
        </section>
        <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-ink-soft">Contacto</h2>
          {comisionista?.telefono ? <>
            <p className="money mb-3 text-lg font-bold text-ink">📱 {comisionista.telefono}</p>
            <div className="grid grid-cols-2 gap-2">
              {construirLinkWhatsapp(comisionista.telefono) && <a href={construirLinkWhatsapp(comisionista.telefono)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-success py-3 text-center text-sm font-bold text-white"><WhatsappIcon className="h-4 w-4" /> WhatsApp</a>}
              <a href={'tel:' + String(comisionista.telefono).replace(/[^\d+]/g, '')} className="rounded-xl border border-line bg-paper py-3 text-center text-sm font-bold text-ink">📞 Llamar</a>
            </div>
          </> : <p className="text-sm text-ink-soft">Sin celular registrado.</p>}
        </section>
        <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-ink-soft">Datos personales</h2>
          <dl className="divide-y divide-line text-sm">
            {[['DNI',comisionista?.dni],['Dirección',comisionista?.direccion],['Fecha de registro',comisionista?.creadoEn?.toDate ? comisionista.creadoEn.toDate().toLocaleDateString('es-PE') : null]].map(([label,valor])=><div key={label} className="flex items-start justify-between gap-3 py-2.5"><dt className="text-ink-soft">{label}</dt><dd className="min-w-0 break-words text-right font-bold text-ink">{valor || '—'}</dd></div>)}
          </dl>
        </section>
        <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-ink-soft">Resumen financiero</h2>
        <div className="mb-6 grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-xs text-ink-soft">Total prestado</p>
            <p className="money mt-1 text-xl font-semibold text-brand">
              S/ {totales.prestado.toFixed(2)}
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-xs text-ink-soft">Seguro acumulado</p>
            <p className="money mt-1 text-xl font-semibold text-gold">
              S/ {totales.seguro.toFixed(2)}
            </p>
          </div>
        </div>

        </section>
        <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
        <p className="mb-3 text-sm font-semibold text-ink">
          {clientes.length} cliente{clientes.length !== 1 ? 's' : ''} ·{' '}
          {prestamos.length} prestamo{prestamos.length !== 1 ? 's' : ''}
        </p>

        {/* Toggle de vista */}
        <div className="mb-4 flex gap-2 rounded-xl bg-line/40 p-1">
          <button
            onClick={() => setVista('clientes')}
            className={`flex-1 rounded-lg py-2 text-sm font-medium transition-colors ${
              vista === 'clientes' ? 'bg-brand text-white shadow-sm' : 'text-ink-soft'
            }`}
          >
            Clientes
          </button>
          <button
            onClick={() => setVista('prestamos')}
            className={`flex-1 rounded-lg py-2 text-sm font-medium transition-colors ${
              vista === 'prestamos' ? 'bg-brand text-white shadow-sm' : 'text-ink-soft'
            }`}
          >
            Prestamos
          </button>
        </div>

        {vista === 'clientes' && (
          <>
            {clientes.length === 0 && (
              <div className="rounded-2xl border border-dashed border-line p-8 text-center text-ink-soft">
                Este comisionista todavia no tiene clientes registrados.
              </div>
            )}

            <ul className="space-y-3">
              {clientes.map((c) => (
                <li key={c.id} className="flex items-center gap-2">
                  <Link
                    to={`/clientes/${c.id}`}
                    className={`flex flex-1 min-w-0 items-center justify-between rounded-2xl border border-line border-l-4 p-4 active:bg-paper transition-colors ${
                      ESTADO_CLIENTE_STYLES[c.estado]?.border || ''
                    } ${ESTADO_CLIENTE_STYLES[c.estado]?.bg || 'bg-surface'}`}
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-ink truncate">{c.nombre}</p>
                      <p className="text-sm text-ink-soft">DNI {c.dni}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <EtiquetaEstadoCliente estado={c.estado} />
                      <span className="text-ink-soft text-lg">›</span>
                    </div>
                  </Link>
                  {construirLinkWhatsapp(c.telefono) && (
                    <a
                      href={construirLinkWhatsapp(c.telefono)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Escribir a ${c.nombre} por WhatsApp`}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-success/30 bg-success-soft text-success active:scale-95 transition-transform"
                    >
                      <WhatsappIcon className="h-5 w-5" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}

        {vista === 'prestamos' && (
          <PrestamosDelComisionista prestamos={prestamos} clientes={clientes} />
        )}
        </section>
      </main>
    </div>
  )
}

// Vigente = aprobado, no renovado, y todavia no terminado de pagar.
// Cualquier otra cosa (pendiente de aprobacion, rechazado, renovado,
// o ya cancelado) ya no esta "activo" y se manda a la seccion gris.
function esPrestamoActivo(p) {
  const pagadas = p.cuotasPagadas || 0
  const total = p.totalCuotas || 0
  const completado = pagadas === total && total > 0
  return solicitudEstaAprobada(p) && !p.renovado && !completado
}

function PrestamosDelComisionista({ prestamos, clientes }) {
  // Mapa clienteId -> nombre, construido a partir de los clientes ya
  // cargados (evita hacer una lectura extra por cada prestamo).
  const nombrePorCliente = clientes.reduce((acc, c) => {
    acc[c.id] = c.nombre
    return acc
  }, {})

  if (prestamos.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line p-8 text-center text-ink-soft">
        Este comisionista todavia no tiene prestamos registrados.
      </div>
    )
  }

  const activos = prestamos.filter(esPrestamoActivo)
  const noVigentes = prestamos.filter((p) => !esPrestamoActivo(p))

  return (
    <>
      {activos.length === 0 && (
        <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-ink-soft">
          Este comisionista no tiene prestamos activos ahora mismo.
        </div>
      )}

      {activos.length > 0 && (
        <ul className="space-y-3">
          {activos.map((p) => (
            <TarjetaPrestamo key={p.id} prestamo={p} nombreCliente={nombrePorCliente[p.clienteId]} />
          ))}
        </ul>
      )}

      {noVigentes.length > 0 && (
        <>
          <p className="mt-6 mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">
            No vigentes ({noVigentes.length})
          </p>
          {/* grayscale fuerza gris incluso en los badges de color (gold,
              danger, success) — asi quedan claramente fuera de foco
              frente a los prestamos activos de arriba. */}
          <ul className="space-y-3 opacity-70 grayscale">
            {noVigentes.map((p) => (
              <TarjetaPrestamo key={p.id} prestamo={p} nombreCliente={nombrePorCliente[p.clienteId]} />
            ))}
          </ul>
        </>
      )}
    </>
  )
}

function TarjetaPrestamo({ prestamo: p, nombreCliente }) {
  const pagadas = p.cuotasPagadas || 0
  const total = p.totalCuotas || 0
  const progreso = total > 0 ? Math.round((pagadas / total) * 100) : 0
  const completado = pagadas === total && total > 0

  const badge =
    p.estadoSolicitud === ESTADO_SOLICITUD.PENDIENTE
      ? { texto: 'Pendiente', clase: 'bg-gold-soft text-gold' }
      : p.estadoSolicitud === ESTADO_SOLICITUD.RECHAZADO
      ? { texto: 'Rechazado', clase: 'bg-danger-soft text-danger' }
      : p.renovado
      ? { texto: 'Renovado', clase: 'bg-line text-ink-soft' }
      : completado
      ? { texto: 'Cancelado', clase: 'bg-success-soft text-success' }
      : { texto: 'Activo', clase: 'bg-warning-soft text-warning' }

  return (
    <li>
      <Link
        to={`/prestamos/${p.id}/cuotas`}
        className="block rounded-2xl border border-line bg-surface p-4 active:bg-paper transition-colors"
      >
        <div className="flex items-start justify-between mb-2">
          <div>
            <p className="font-medium text-ink">{nombreCliente || 'Cliente'}</p>
            <p className="money text-lg font-bold text-ink">
              S/ {(p.montoPrestado || 0).toFixed(2)}
            </p>
            <p className="text-xs text-ink-soft mt-0.5">
              {TIPO_CUOTA_LABELS[p.tipoCuota]} · {p.tasaInteres}% interes
            </p>
          </div>
          <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${badge.clase}`}>
            {badge.texto}
          </span>
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-xs text-ink-soft">
            <span>{pagadas}/{total} cuotas pagadas</span>
            <span>{progreso}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-line overflow-hidden">
            <div
              className="h-full rounded-full bg-brand transition-all"
              style={{ width: `${progreso}%` }}
            />
          </div>
        </div>
      </Link>
    </li>
  )
}
