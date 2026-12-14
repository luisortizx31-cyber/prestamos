import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { doc, getDoc, collection, query, where, onSnapshot } from 'firebase/firestore'
import { db } from '../../config/firebase'
import { listarPrestamosPorCliente } from '../../services/prestamosService'
import { recalcularEstadoCliente } from '../../services/clienteEstadoService'
import { EtiquetaEstadoCliente } from '../shared/EtiquetaEstadoCliente'
import { BotonOfrecerRenovacion } from '../shared/BotonOfrecerRenovacion'
import { BotonEditarPrestamo } from '../shared/BotonEditarPrestamo'
import { ModalCobro } from '../shared/ModalCobro'
import { ModalRecalendarizar } from '../shared/ModalRecalendarizar'
import { ConfirmarClaveMaestro } from '../shared/ConfirmarClaveMaestro'
import { WhatsappIcon } from '../shared/WhatsappIcon'
import RegistroPrestamo from './RegistroPrestamo'
import EditarCliente from './EditarCliente'
import { useAuth } from '../../context/AuthContext'
import { useRole } from '../../hooks/useRole'
import {
  TIPO_CUOTA,
  TIPO_CUOTA_LABELS,
  ESTADO_SOLICITUD,
  ESTADO_CUOTA,
  METODO_PAGO,
  solicitudEstaAprobada,
} from '../../models/prestamo'
import {
  debeOfrecerRenovacion,
  obtenerPrestamosVigentes,
  MAX_PRESTAMOS_VIGENTES,
} from '../../utils/renovacion'
import { construirLinkWhatsapp } from '../../utils/whatsapp'

export default function DetalleCliente() {
  const { clienteId } = useParams()
  const navigate = useNavigate()
  const { esMaestro } = useRole()
  const { usuarioAuth } = useAuth()
  const [cliente, setCliente] = useState(null)
  const [prestamos, setPrestamos] = useState([])
  const [cargando, setCargando] = useState(true)
  const [prestamoExpandido, setPrestamoExpandido] = useState(null)
  const [cuotaActiva, setCuotaActiva] = useState(null) // { cuota, prestamoId }
  const [recalendarizacionActiva, setRecalendarizacionActiva] = useState(null) // { cuota, prestamoId }
  // Cuando el Maestro cobra o recalendariza en un cliente que no es
  // suyo, primero se le pide reconfirmar su PIN (ver
  // ConfirmarClaveMaestro.jsx) — esto guarda la accion en espera.
  const [confirmacionPendiente, setConfirmacionPendiente] = useState(null) // { accion, cuota, prestamoId }
  // Las fotos del DNI no se cargan hasta que el usuario las pide -
  // evita gastar ancho de banda/lecturas de Storage en cada visita.
  const [verFotosDni, setVerFotosDni] = useState(false)
  // Separa los prestamos ya cancelados (pagados por completo) de los
  // demas, para que no se mezclen en la misma lista.
  const [vistaPrestamos, setVistaPrestamos] = useState('activos') // 'activos' | 'renovados' | 'cancelados' | 'rechazados'
  // Formularios de prestamo (nuevo/editar/renovar) y de editar cliente:
  // se abren como modal encima de esta misma pantalla, y al guardar se
  // vuelve a cargar() para reflejar el cambio sin navegar a ningun lado.
  const [modalPrestamo, setModalPrestamo] = useState(null) // null | { modo, prestamoId? , prestamoOrigenId? }
  const [modalEditarCliente, setModalEditarCliente] = useState(false)

  async function cargar() {
    try {
      const [snapCliente, listaPrestamos] = await Promise.all([
        getDoc(doc(db, 'clientes', clienteId)),
        listarPrestamosPorCliente(clienteId),
      ])
      if (snapCliente.exists()) {
        setCliente({ id: snapCliente.id, ...snapCliente.data() })
      }
      setPrestamos(listaPrestamos)

      const nuevoEstado = await recalcularEstadoCliente(
        clienteId,
        esMaestro ? undefined : usuarioAuth?.uid
      )
      if (nuevoEstado) {
        setCliente((prev) => (prev ? { ...prev, estado: nuevoEstado } : prev))
      }
    } catch (err) {
      console.error('[DetalleCliente]', err)
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteId, esMaestro, usuarioAuth])

  // Auto-expande un préstamo vigente cuando carga la data (si hay dos,
  // alcanza con abrir el primero — el comisionista puede desplegar el
  // otro a mano).
  useEffect(() => {
    const [vigente] = obtenerPrestamosVigentes(prestamos)
    if (vigente) setPrestamoExpandido(vigente.id)
  }, [prestamos])

  if (cargando) return <Cargando />

  if (!cliente) {
    return (
      <div className="flex min-h-screen items-center justify-center text-ink-soft">
        Cliente no encontrado.
      </div>
    )
  }

  // Un comisionista SIEMPRE es dueño de los clientes que ve (las
  // Security Rules ya se lo garantizan). El Maestro, en cambio, ve
  // TODOS los clientes — pero solo debe tener los controles de
  // "comisionista" (nuevo prestamo, editar, cobrar) en los que registro
  // el mismo desde "Mi Cartera", no en los de otros comisionistas.
  const esPropietario = cliente.comisionistaId === usuarioAuth?.uid

  // El Maestro puede cobrar o recalendarizar cuotas de CUALQUIER
  // cliente (no solo los suyos), pero si el cliente no es suyo primero
  // debe reconfirmar su PIN (ver ConfirmarClaveMaestro.jsx) antes de
  // abrir el modal correspondiente.
  function handleAccionCuota(accion, cuota, prestamoId) {
    if (esPropietario) {
      if (accion === 'cobrar') setCuotaActiva({ cuota, prestamoId })
      else setRecalendarizacionActiva({ cuota, prestamoId })
    } else {
      setConfirmacionPendiente({ accion, cuota, prestamoId })
    }
  }

  const totalPrestado = prestamos.reduce((acc, p) => acc + (p.montoPrestado || 0), 0)
  // Regla de negocio: hasta MAX_PRESTAMOS_VIGENTES (2) prestamos
  // vigentes a la vez. Al llegar al maximo, o mientras haya uno
  // pendiente de aprobacion, no se puede registrar uno nuevo e
  // independiente — solo renovar o recalendarizar los que ya tiene.
  const prestamosVigentes = obtenerPrestamosVigentes(prestamos)
  const tienePendiente = prestamosVigentes.some(
    (p) => p.estadoSolicitud === ESTADO_SOLICITUD.PENDIENTE
  )
  const puedeAgregarNuevo = !tienePendiente && prestamosVigentes.length < MAX_PRESTAMOS_VIGENTES
  const prestamosOrdenados = [...prestamos].sort((a, b) => {
    const fa = a.creadoEn?.toDate ? a.creadoEn.toDate() : new Date(a.creadoEn || 0)
    const fb = b.creadoEn?.toDate ? b.creadoEn.toDate() : new Date(b.creadoEn || 0)
    return fb - fa
  })
  // Mismo criterio que la etiqueta "Cancelado" de la tarjeta: pagado por
  // completo, sin ser una solicitud pendiente/rechazada ni un prestamo
  // ya renovado (ese va aparte, marcado con opacidad, no como cancelado).
  const esCancelado = (p) => {
    const pagadas = p.cuotasPagadas || 0
    const total = p.totalCuotas || 0
    return (
      p.estadoSolicitud !== ESTADO_SOLICITUD.PENDIENTE &&
      p.estadoSolicitud !== ESTADO_SOLICITUD.RECHAZADO &&
      !p.renovado &&
      total > 0 &&
      pagadas === total
    )
  }
  const esRechazado = (p) => p.estadoSolicitud === ESTADO_SOLICITUD.RECHAZADO
  const prestamosCancelados = prestamosOrdenados.filter(esCancelado)
  const prestamosRechazados = prestamosOrdenados.filter(esRechazado)
  const prestamosRenovados = prestamosOrdenados.filter((p) => p.renovado)
  const prestamosActivos = prestamosOrdenados.filter(
    (p) => !esCancelado(p) && !esRechazado(p) && !p.renovado
  )
  const prestamosVisibles =
    vistaPrestamos === 'cancelados'
      ? prestamosCancelados
      : vistaPrestamos === 'rechazados'
      ? prestamosRechazados
      : vistaPrestamos === 'renovados'
      ? prestamosRenovados
      : prestamosActivos

  return (
    <div className="min-h-screen bg-paper pb-16">
      <div className="mx-auto max-w-2xl p-4 space-y-4">
        <button type="button" onClick={() => navigate(-1)} className="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-soft">← Volver</button>
        <section className="overflow-hidden rounded-3xl border border-line bg-surface shadow-sm">
          <div className="relative bg-gradient-to-br from-brand-dark via-brand to-[#0c261d] px-4 pb-14 pt-6 text-center">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-white/70">Cliente</p>
          </div>
          <div className="relative z-10 -mt-12 flex flex-col items-center px-4 pb-4 text-center">
            <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-4 border-surface bg-paper shadow-md">
              {cliente.fotoUrl ? <img src={cliente.fotoUrl} alt={cliente.nombre} className="h-full w-full object-cover" /> : <span className="text-3xl font-extrabold text-ink-soft">{(cliente.nombre || '?').trim().charAt(0).toUpperCase()}</span>}
            </div>
            <h1 className="mt-2 break-words text-xl font-extrabold text-ink">{cliente.nombre}</h1>
            <div className="mt-2"><EtiquetaEstadoCliente estado={cliente.estado} /></div>
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-ink-soft">Contacto</h2>
          {cliente.telefono ? <>
            <p className="money mb-3 text-lg font-bold text-ink">📱 {cliente.telefono}</p>
            <div className="grid grid-cols-2 gap-2">
              {construirLinkWhatsapp(cliente.telefono) && <a href={construirLinkWhatsapp(cliente.telefono)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-success py-3 text-center text-sm font-bold text-white"><WhatsappIcon className="h-4 w-4" /> WhatsApp</a>}
              <a href={'tel:' + String(cliente.telefono).replace(/[^\d+]/g, '')} className="rounded-xl border border-line bg-paper py-3 text-center text-sm font-bold text-ink">📞 Llamar</a>
            </div>
          </> : <p className="text-sm text-ink-soft">Sin celular registrado.</p>}
        </section>

        <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-ink-soft">Datos personales</h2>
            {(esPropietario || esMaestro) && <button type="button" onClick={() => setModalEditarCliente(true)} className="rounded-lg border border-line bg-paper px-3 py-1.5 text-xs font-semibold text-ink">✏️ Editar datos</button>}
          </div>
          <div className="divide-y divide-line text-sm">
            <Dato label="DNI" valor={cliente.dni || '—'} />
            {cliente.direccion && <Dato label="Dirección" valor={cliente.direccion} />}
            <Dato label="Total prestado" valor={<span className="money font-bold text-brand">S/ {totalPrestado.toFixed(2)}</span>} />
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-ink-soft">Documentos</h2>
          {!(cliente.dniFrenteUrl || cliente.dniReversoUrl) && <p className="text-sm text-ink-soft">Sin documentos de identidad registrados.</p>}
            {(cliente.dniFrenteUrl || cliente.dniReversoUrl) && (
              <div className="pt-2">
                {verFotosDni ? (
                  <div className="grid grid-cols-2 gap-3">
                    {cliente.dniFrenteUrl && (
                      <a href={cliente.dniFrenteUrl} target="_blank" rel="noopener noreferrer">
                        <img
                          src={cliente.dniFrenteUrl}
                          alt="DNI frente"
                          className="aspect-[4/3] w-full rounded-lg border border-line object-cover"
                        />
                      </a>
                    )}
                    {cliente.dniReversoUrl && (
                      <a href={cliente.dniReversoUrl} target="_blank" rel="noopener noreferrer">
                        <img
                          src={cliente.dniReversoUrl}
                          alt="DNI reverso"
                          className="aspect-[4/3] w-full rounded-lg border border-line object-cover"
                        />
                      </a>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setVerFotosDni(true)}
                    className="rounded-lg border border-line bg-paper px-3 py-2 text-sm font-medium text-ink active:scale-95 transition-transform"
                  >
                    Ver DNI
                  </button>
                )}
              </div>
            )}

        </section>

        <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm space-y-4">
        {/* Cabecera de préstamos */}
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">Prestamos ({prestamos.length})</h2>
          {esPropietario && puedeAgregarNuevo && (
            <button
              type="button"
              onClick={() => setModalPrestamo({ modo: 'nuevo' })}
              className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white"
            >
              + Nuevo prestamo
            </button>
          )}
        </div>

        {esPropietario && prestamosVigentes.length > 0 && (
          <p className="text-xs text-ink-soft -mt-2">
            {tienePendiente
              ? 'Tiene una solicitud pendiente de aprobacion. No se puede registrar otro prestamo.'
              : prestamosVigentes.length >= MAX_PRESTAMOS_VIGENTES
              ? `Ya tiene ${MAX_PRESTAMOS_VIGENTES} prestamos activos (el maximo). Solo puede renovar o recalendarizar los que ya tiene.`
              : prestamosVigentes.some(debeOfrecerRenovacion)
              ? 'Ya tiene un prestamo activo. Puede registrar otro nuevo, o renovar el actual (ver abajo).'
              : 'Ya tiene un prestamo activo. Puede registrar otro nuevo, o renovarlo cuando pague la primera cuota.'}
          </p>
        )}

        {prestamos.length === 0 && (
          <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-ink-soft">
            Este cliente aun no tiene prestamos registrados.
          </div>
        )}

        {prestamos.length > 0 && (
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-surface p-1">
            <button
              type="button"
              onClick={() => setVistaPrestamos('activos')}
              className={`rounded-lg py-2 text-sm font-medium transition-colors ${
                vistaPrestamos === 'activos' ? 'bg-brand text-white' : 'text-ink-soft'
              }`}
            >
              Activos ({prestamosActivos.length})
            </button>
            <button
              type="button"
              onClick={() => setVistaPrestamos('renovados')}
              className={`rounded-lg py-2 text-sm font-medium transition-colors ${
                vistaPrestamos === 'renovados' ? 'bg-brand text-white' : 'text-ink-soft'
              }`}
            >
              Renovados ({prestamosRenovados.length})
            </button>
            <button
              type="button"
              onClick={() => setVistaPrestamos('cancelados')}
              className={`rounded-lg py-2 text-sm font-medium transition-colors ${
                vistaPrestamos === 'cancelados' ? 'bg-brand text-white' : 'text-ink-soft'
              }`}
            >
              Cancelados ({prestamosCancelados.length})
            </button>
            <button
              type="button"
              onClick={() => setVistaPrestamos('rechazados')}
              className={`rounded-lg py-2 text-sm font-medium transition-colors ${
                vistaPrestamos === 'rechazados' ? 'bg-brand text-white' : 'text-ink-soft'
              }`}
            >
              Rechazados ({prestamosRechazados.length})
            </button>
          </div>
        )}

        {prestamos.length > 0 && prestamosVisibles.length === 0 && (
          <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-ink-soft">
            {vistaPrestamos === 'cancelados'
              ? 'Todavia no tiene ningun prestamo cancelado.'
              : vistaPrestamos === 'rechazados'
              ? 'Todavia no tiene ningun prestamo rechazado.'
              : vistaPrestamos === 'renovados'
              ? 'Todavia no tiene ningun prestamo renovado.'
              : 'No tiene prestamos activos en este momento.'}
          </div>
        )}

        <ul className="space-y-3">
          {prestamosVisibles.map((p, index) => {
            const pagadas = p.cuotasPagadas || 0
            const total = p.totalCuotas || 0
            const progreso = total > 0 ? Math.round((pagadas / total) * 100) : 0
            const expandido = prestamoExpandido === p.id
            // Cada tarjeta alterna de color para que se note donde termina
            // un prestamo y empieza el siguiente (antes todos eran blancos
            // y el boton "Editar solicitud" parecia flotar entre dos).
            const puedeEditar =
              esPropietario &&
              (esMaestro
                ? !p.renovado && !(p.cuotasPagadas > 0)
                : p.estadoSolicitud === ESTADO_SOLICITUD.PENDIENTE)
            const puedeRenovar = esPropietario && debeOfrecerRenovacion(p)

            return (
              <li key={p.id}>
                <div
                  className={`rounded-2xl border overflow-hidden transition-all ${
                    expandido ? 'border-brand/30 ring-1 ring-brand/10' : 'border-line'
                  } ${index % 2 === 0 ? 'bg-surface' : 'bg-brand-soft'}`}
                >
                  {/* Header del préstamo: toca para expandir/colapsar */}
                  <button
                    onClick={() => setPrestamoExpandido(expandido ? null : p.id)}
                    className="w-full p-4 text-left active:bg-paper transition-colors"
                  >
                    <div className="flex items-start justify-between mb-3">
                      <div>
                        <p className="money text-xl font-bold text-ink">
                          S/ {(p.montoPrestado || 0).toFixed(2)}
                        </p>
                        <p className="text-xs text-ink-soft mt-0.5">
                          {TIPO_CUOTA_LABELS[p.tipoCuota]} · {p.tasaInteres}% interes
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-medium px-2.5 py-1 rounded-full ${
                            p.estadoSolicitud === ESTADO_SOLICITUD.PENDIENTE
                              ? 'bg-gold-soft text-gold'
                              : p.estadoSolicitud === ESTADO_SOLICITUD.RECHAZADO
                              ? 'bg-danger-soft text-danger'
                              : p.renovado
                              ? 'bg-line text-ink-soft'
                              : pagadas === total && total > 0
                              ? 'bg-success-soft text-success'
                              : 'bg-warning-soft text-warning'
                          }`}
                        >
                          {p.estadoSolicitud === ESTADO_SOLICITUD.PENDIENTE
                            ? 'Pendiente'
                            : p.estadoSolicitud === ESTADO_SOLICITUD.RECHAZADO
                            ? 'Rechazado'
                            : p.renovado
                            ? 'Renovado'
                            : pagadas === total && total > 0
                            ? 'Cancelado'
                            : 'Activo'}
                        </span>
                        <span className="text-xs text-ink-soft">{expandido ? '▲' : '▼'}</span>
                      </div>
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

                    {p.montoSeguro > 0 && (
                      <p className="mt-2 text-xs text-ink-soft">
                        Seguro: <span className="money">S/ {p.montoSeguro.toFixed(2)}</span>
                      </p>
                    )}
                  </button>

                  {/* Cuotas expandidas en tiempo real */}
                  {expandido && (
                    <CuotasInline
                      prestamo={p}
                      comisionistaId={usuarioAuth?.uid}
                      esMaestro={esMaestro}
                      esPropietario={esPropietario}
                      onCobrar={(cuota) => handleAccionCuota('cobrar', cuota, p.id)}
                      onRecalendarizar={(cuota) => handleAccionCuota('recalendarizar', cuota, p.id)}
                    />
                  )}

                  {/* Acciones del prestamo: van dentro de la misma tarjeta
                      (con separador) para que quede claro a cual de los
                      prestamos pertenecen. */}
                  {(puedeEditar || puedeRenovar) && (
                    <div className="border-t border-line px-4 pb-4">
                      {puedeEditar && (
                        <BotonEditarPrestamo
                          prestamo={p}
                          esMaestro={esMaestro}
                          onEditar={(prestamoId) => setModalPrestamo({ modo: 'editar', prestamoId })}
                        />
                      )}
                      {puedeRenovar && (
                        <BotonOfrecerRenovacion
                          prestamo={p}
                          onRenovar={(prestamoOrigenId) =>
                            setModalPrestamo({ modo: 'renovar', prestamoOrigenId })
                          }
                        />
                      )}
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
        </section>
      </div>

      {cuotaActiva && (
        <ModalCobro
          cuota={cuotaActiva.cuota}
          prestamoId={cuotaActiva.prestamoId}
          // El cobro siempre queda a nombre del comisionista DUEÑO del
          // cliente (aunque quien lo registre sea el Maestro cubriendolo)
          // — asi la comision y la visibilidad de sus propias cuotas no
          // se le rompen al comisionista original. Para sus propios
          // clientes esto es lo mismo que usuarioAuth.uid de todos modos.
          comisionistaId={cliente.comisionistaId}
          clienteId={clienteId}
          onCerrar={() => setCuotaActiva(null)}
        />
      )}

      {recalendarizacionActiva && (
        <ModalRecalendarizar
          prestamo={prestamos.find((p) => p.id === recalendarizacionActiva.prestamoId)}
          prestamoId={recalendarizacionActiva.prestamoId}
          comisionistaId={cliente.comisionistaId}
          clienteId={clienteId}
          onCerrar={() => setRecalendarizacionActiva(null)}
        />
      )}

      {confirmacionPendiente && (
        <ConfirmarClaveMaestro
          onConfirmar={() => {
            if (confirmacionPendiente.accion === 'cobrar') {
              setCuotaActiva(confirmacionPendiente)
            } else {
              setRecalendarizacionActiva(confirmacionPendiente)
            }
            setConfirmacionPendiente(null)
          }}
          onCancelar={() => setConfirmacionPendiente(null)}
        />
      )}

      {modalPrestamo && (
        <RegistroPrestamo
          clienteId={clienteId}
          prestamoId={modalPrestamo.modo === 'editar' ? modalPrestamo.prestamoId : undefined}
          prestamoOrigenId={modalPrestamo.modo === 'renovar' ? modalPrestamo.prestamoOrigenId : undefined}
          onCerrar={() => setModalPrestamo(null)}
          onGuardado={() => {
            setModalPrestamo(null)
            cargar()
          }}
        />
      )}

      {modalEditarCliente && (
        <EditarCliente
          clienteId={clienteId}
          onCerrar={() => setModalEditarCliente(false)}
          onGuardado={() => {
            setModalEditarCliente(false)
            cargar()
          }}
        />
      )}
    </div>
  )
}

// Cuotas en tiempo real dentro de la tarjeta del préstamo
function CuotasInline({ prestamo, comisionistaId, esMaestro, esPropietario, onCobrar, onRecalendarizar }) {
  const [cuotas, setCuotas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    const ref = collection(db, 'prestamos', prestamo.id, 'cuotas')
    const q = esMaestro
      ? query(ref)
      : query(ref, where('comisionistaId', '==', comisionistaId))

    const unsub = onSnapshot(
      q,
      (snap) => {
        setCuotas(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => a.numero - b.numero)
        )
        setCargando(false)
      },
      (err) => {
        console.error('[CuotasInline]', err)
        setError('No se pudieron cargar las cuotas.')
        setCargando(false)
      }
    )
    return () => unsub()
  }, [prestamo.id, comisionistaId, esMaestro])

  if (cargando) {
    return (
      <div className="border-t border-line px-4 py-3 text-sm text-ink-soft">
        Cargando cuotas...
      </div>
    )
  }

  if (error) {
    return (
      <div className="border-t border-line px-4 py-3 text-sm text-danger">{error}</div>
    )
  }

  return (
    <div className="border-t border-line">
      {/* Alertas del estado del préstamo */}
      {prestamo.estadoSolicitud === ESTADO_SOLICITUD.PENDIENTE && (
        <div className="mx-4 mt-3 rounded-xl border border-gold/30 bg-gold-soft px-3 py-2">
          <p className="text-xs font-semibold text-gold">
            ⏳ Pendiente de aprobacion del maestro
          </p>
        </div>
      )}
      {prestamo.estadoSolicitud === ESTADO_SOLICITUD.RECHAZADO && (
        <div className="mx-4 mt-3 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2">
          <p className="text-xs font-semibold text-danger">✕ Credito rechazado</p>
          {prestamo.motivoRechazoCredito && (
            <p className="mt-0.5 text-xs text-danger/80">
              Motivo: {prestamo.motivoRechazoCredito}
            </p>
          )}
        </div>
      )}
      {prestamo.renovado && (
        <div className="mx-4 mt-3 rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-xs font-semibold text-ink-soft">
            ⭐ Prestamo renovado — las cuotas pendientes se fusionaron en el prestamo nuevo.
          </p>
        </div>
      )}

      <ul className="space-y-1.5 p-4 pt-3">
        {(() => {
          // Solo tiene sentido recalendarizar la cuota pendiente mas
          // antigua (la "actual") — y solo si el tipo de cuota admite
          // correrse un periodo (no aplica a fecha_especifica, que es
          // pago unico).
          const primeraPendiente = cuotas.find((c) => c.estado === ESTADO_CUOTA.PENDIENTE)
          const admiteRecalendarizar = prestamo.tipoCuota !== TIPO_CUOTA.FECHA_ESPECIFICA

          return cuotas.map((cuota) => {
          const pagada = cuota.estado === ESTADO_CUOTA.PAGADO
          const porVerificar = cuota.estado === ESTADO_CUOTA.POR_VERIFICAR
          const esPendiente = cuota.estado === ESTADO_CUOTA.PENDIENTE
          const esLaActual = esPendiente && primeraPendiente?.id === cuota.id
          const fechaVenc = cuota.fechaVencimiento?.toDate
            ? cuota.fechaVencimiento.toDate()
            : new Date(cuota.fechaVencimiento)
          // Si ya tiene un abono parcial, no cuenta como vencida/morosa
          // aunque la fecha haya pasado — solo le falta la diferencia
          // (ver clienteEstadoService.js y ModalCobro.jsx).
          const tieneAbono = esPendiente && cuota.montoPagado > 0
          const vencida = esPendiente && fechaVenc < new Date() && !tieneAbono
          // Mientras esta "por_verificar", lo que corresponde mostrar es
          // el abono que efectivamente se registro ahora (puede ser
          // parcial), no el monto completo de la cuota.
          const montoMostrar = tieneAbono
            ? cuota.monto - cuota.montoPagado
            : porVerificar
            ? cuota.montoAbono ?? cuota.monto
            : cuota.monto

          return (
            <li
              key={cuota.id}
              className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 ${
                pagada
                  ? 'bg-success-soft'
                  : porVerificar
                  ? 'bg-gold-soft'
                  : vencida
                  ? 'bg-danger-soft'
                  : tieneAbono
                  ? 'bg-brand-soft'
                  : 'bg-paper'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                    pagada
                      ? 'bg-success text-white'
                      : porVerificar
                      ? 'bg-gold text-white'
                      : vencida
                      ? 'bg-danger text-white'
                      : 'bg-line text-ink-soft'
                  }`}
                >
                  {pagada ? '✓' : porVerificar ? '⏳' : cuota.numero}
                </div>
                <div className="min-w-0">
                  <p
                    className={`text-xs font-medium ${
                      pagada
                        ? 'text-success'
                        : porVerificar
                        ? 'text-gold'
                        : vencida
                        ? 'text-danger'
                        : 'text-ink'
                    }`}
                  >
                    {formatFecha(fechaVenc)}
                    {vencida && <span className="ml-1 font-bold">· VENCIDA</span>}
                    {porVerificar && <span className="ml-1">· EN REVISION</span>}
                    {cuota.recalendarizada && (
                      <span className="ml-1 text-ink-soft">· ↻ PUESTA AL DIA</span>
                    )}
                    {cuota.recalendarizacionPendiente && (
                      <span className="ml-1 text-gold">· 🕐 RECALENDARIZACION EN REVISION</span>
                    )}
                  </p>
                  {tieneAbono && (
                    <p className="text-xs text-brand">
                      Abonado S/ {formatMonto(cuota.montoPagado)}
                    </p>
                  )}
                  {(pagada || porVerificar) &&
                    cuota.metodoPago === METODO_PAGO.YAPE &&
                    cuota.codigoYape && (
                      <p className="font-mono text-xs opacity-60 truncate">
                        Yape: {cuota.codigoYape}
                      </p>
                    )}
                  {(pagada || porVerificar) &&
                    cuota.metodoPago === METODO_PAGO.EFECTIVO && (
                      <p className="text-xs opacity-60">Efectivo</p>
                    )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="money text-sm font-semibold text-ink">
                  S/ {formatMonto(montoMostrar)}
                </span>
                {esPendiente &&
                  !cuota.recalendarizacionPendiente &&
                  (esPropietario || esMaestro) &&
                  !prestamo.renovado &&
                  solicitudEstaAprobada(prestamo) && (
                    <button
                      onClick={() => onCobrar(cuota)}
                      className={`rounded-lg px-2 py-1.5 text-xs font-semibold text-white active:scale-95 transition-transform ${
                        vencida ? 'bg-danger' : 'bg-brand'
                      }`}
                    >
                      Cobrar
                    </button>
                  )}
                {esLaActual &&
                  !cuota.recalendarizacionPendiente &&
                  admiteRecalendarizar &&
                  (esPropietario || esMaestro) &&
                  !prestamo.renovado &&
                  solicitudEstaAprobada(prestamo) && (
                    <button
                      onClick={() => onRecalendarizar(cuota)}
                      title="El cliente paga solo el interes y todas las cuotas pendientes se corren un periodo"
                      className="rounded-lg border border-gold/40 bg-gold-soft px-2 py-1.5 text-xs font-semibold text-gold active:scale-95 transition-transform"
                    >
                      ↻ Interés
                    </button>
                  )}
              </div>
            </li>
          )
          })
        })()}
      </ul>
    </div>
  )
}

function Dato({ label, valor }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <span className="text-sm text-ink-soft">{label}</span>
      <span className="min-w-0 break-words text-right text-sm font-bold text-ink">{valor}</span>
    </div>
  )
}

function Cargando() {
  return (
    <div className="flex min-h-screen items-center justify-center text-ink-soft">
      Cargando...
    </div>
  )
}

function formatFecha(fecha) {
  if (!fecha) return '—'
  return new Date(fecha).toLocaleDateString('es-PE', {
    day: '2-digit', month: 'short', year: 'numeric',
  })
}

// Sin decimales cuando son .00 (ej. "310" en vez de "310.00") — en la
// fila de cada cuota el monto compite por espacio con la fecha y los
// botones de accion, y los ".00" no aportan nada la mayoria de las veces.
function formatMonto(monto) {
  const valor = monto || 0
  return valor % 1 === 0 ? valor.toFixed(0) : valor.toFixed(2)
}
