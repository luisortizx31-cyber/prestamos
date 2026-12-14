import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { listarClientesPorComisionista } from '../../services/clientesService'
import { listarPrestamosPorComisionista } from '../../services/prestamosService'
import { logout } from '../../services/authService'
import { EtiquetaEstadoCliente } from '../shared/EtiquetaEstadoCliente'
import { construirLinkWhatsapp } from '../../utils/whatsapp'
import { WhatsappIcon } from '../shared/WhatsappIcon'
import RegistroCliente from './RegistroCliente'
import CentroVencimientos from '../maestro/CentroVencimientos'
import {
  solicitudEstaAprobada,
  ESTADO_CLIENTE_LABELS,
  ESTADO_CLIENTE_STYLES,
  ESTADO_SOLICITUD,
} from '../../models/prestamo'

export default function DashboardComisionista() {
  const { usuarioAuth, perfil } = useAuth()
  const [pantalla,setPantalla]=useState('inicio')
  const [clientes, setClientes] = useState([])
  const [busqueda, setBusqueda] = useState('')
  const [totalPrestado, setTotalPrestado] = useState(0)
  const [cargando, setCargando] = useState(true)
  // Lista larga = mucho scroll para llegar al buscador de arriba. Se
  // muestran solo los primeros 3 y el resto queda plegado atras de un
  // acordeon (no aplica mientras hay una busqueda activa: ahi se
  // quieren ver TODOS los resultados que matchean).
  const [expandido, setExpandido] = useState(false)
  // Con muchos clientes, encontrar a mano cuales tienen una solicitud
  // pendiente (mas alla del punto parpadeante) se vuelve dificil - esta
  // pestaña filtra la lista a solo esos.
  const [vista, setVista] = useState('todos') // 'todos' | 'pendientes'
  // Filtro por estado de pago (buen pagador / con retrasos / moroso),
  // combinable con la busqueda y con cualquiera de las dos pestañas.
  const [filtroEstado, setFiltroEstado] = useState('')
  // Clientes con al menos una solicitud pendiente de aprobacion del
  // Maestro — se les marca un punto parpadeante en la lista para que el
  // comisionista note de un vistazo cuales tiene que revisar, sin entrar
  // uno por uno.
  const [clientesConPendiente, setClientesConPendiente] = useState(new Set())
  // "+ Nuevo cliente" abre este formulario como modal encima de esta
  // misma pantalla, y al guardar se vuelve a cargar() la lista sin
  // navegar a ningun lado.
  const [modalNuevoCliente, setModalNuevoCliente] = useState(false)

  function cargar() {
    if (!usuarioAuth) return
    Promise.all([
      listarClientesPorComisionista(usuarioAuth.uid),
      listarPrestamosPorComisionista(usuarioAuth.uid),
    ])
      .then(([listaClientes, listaPrestamos]) => {
        // Orden alfabetico: mas facil de recorrer con 70+ clientes que un
        // orden por fecha (para encontrar uno recien agregado ya estan
        // el buscador y la pestaña "Pendientes").
        const ordenados = [...listaClientes].sort((a, b) =>
          (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' })
        )
        setClientes(ordenados)
        // Solo cuenta lo realmente desembolsado: excluye solicitudes
        // pendientes/rechazadas (ver solicitudEstaAprobada en models/prestamo.js).
        const total = listaPrestamos
          .filter(solicitudEstaAprobada)
          .reduce((acc, p) => acc + (p.montoPrestado || 0), 0)
        setTotalPrestado(total)
        setClientesConPendiente(
          new Set(
            listaPrestamos
              .filter((p) => p.estadoSolicitud === ESTADO_SOLICITUD.PENDIENTE)
              .map((p) => p.clienteId)
          )
        )
      })
      .catch(console.error)
      .finally(() => setCargando(false))
  }

  useEffect(() => {
    cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuarioAuth])

  return (
    <div className="min-h-screen bg-paper pb-10">
      <header className="flex items-center justify-between border-b border-line bg-surface px-4 py-4">
        <div>
          <p className="font-mono text-xs tracking-widest text-ink-soft uppercase">
            Comisionista
          </p>
          <h1 className="text-lg font-semibold text-ink">{perfil?.nombre}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/cambiar-pin"
            className="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-soft"
          >
            Cambiar PIN
          </Link>
          <button
            onClick={() => logout()}
            className="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-soft"
          >
            Salir
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-6">
        {pantalla !== 'inicio' && <button type="button" onClick={()=>setPantalla('inicio')} className="mb-4 rounded-lg border border-line px-3 py-2 text-sm text-ink-soft">🏠 Volver al inicio</button>}
        {pantalla==='inicio' && <>
          <div className="relative mb-4 overflow-hidden rounded-3xl bg-gradient-to-br from-brand-dark via-brand to-[#0c261d] p-6 text-white shadow-lg">
            <p className="text-xs font-bold uppercase tracking-widest text-white/70">Usuario comisionista</p>
            <h2 className="mt-1 text-2xl font-extrabold">Préstamos Jhairo</h2>
            <p className="mt-1 text-sm text-white/80">{perfil?.nombre} · Mi cartera</p>
          </div>
          <div className="mb-4 rounded-2xl border border-line bg-surface p-3 shadow-sm">
            <label className="text-xs font-bold text-ink-soft">Buscar en mi cartera</label>
            <input type="search" value={busqueda} onChange={e=>setBusqueda(e.target.value)} placeholder="DNI, nombre o celular" className="mt-2 w-full rounded-xl border border-line bg-paper p-3 text-sm"/>
            {busqueda.trim().length>=2&&<div className="mt-2 divide-y divide-line">{clientes.filter(c=>[c.nombre,c.dni,c.telefono].some(v=>String(v??'').toLowerCase().includes(busqueda.trim().toLowerCase()))).slice(0,8).map(c=><Link key={c.id} to={'/clientes/'+c.id} className="block py-2 text-sm font-semibold text-brand">{c.nombre} ›</Link>)}<button type="button" onClick={()=>{setVista('todos');setPantalla('clientes')}} className="py-2 text-xs font-semibold text-brand">Ver todos los resultados</button></div>}
          </div>
          <CentroVencimientos maestroId={usuarioAuth?.uid} soloCartera resumen onAbrir={()=>setPantalla('vencimientos')}/>
          {!cargando&&<div className="mb-4 rounded-2xl border border-line bg-surface p-4"><p className="text-xs text-ink-soft">Monto total prestado</p><p className="money text-xl font-extrabold text-brand">S/ {totalPrestado.toFixed(2)}</p></div>}
          <div className="grid grid-cols-2 gap-3">
            {[
              ['👥','Mis clientes',()=>{setVista('todos');setBusqueda('');setPantalla('clientes')}],
              ['➕','Nuevo cliente',()=>setModalNuevoCliente(true)],
              ['📝','Solicitudes ('+clientesConPendiente.size+')',()=>{setBusqueda('');setVista('pendientes');setPantalla('clientes')}],
            ].map(([icon,label,accion])=><button key={label} type="button" onClick={accion} className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-surface p-4 text-left shadow-sm"><span className="text-2xl">{icon}</span><span className="text-sm font-bold">{label}</span></button>)}
            <Link to="/checklist-dia" className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-surface p-4 shadow-sm"><span className="text-2xl">📋</span><span className="text-sm font-bold">Cobros del día</span></Link>
            <Link to="/cambiar-pin" className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-surface p-4 shadow-sm"><span className="text-2xl">⚙️</span><span className="text-sm font-bold">Cambiar PIN</span></Link>
          </div>
        </>}
        {pantalla==='vencimientos' && <CentroVencimientos maestroId={usuarioAuth?.uid} soloCartera />}
        {pantalla==='clientes' && <>
        <Link
          to="/checklist-dia"
          className="mb-5 flex items-center justify-between rounded-2xl bg-brand p-4 text-white active:scale-[0.99] transition-transform"
        >
          <div>
            <p className="text-xs uppercase tracking-wide text-white/70">Tu dia</p>
            <p className="font-semibold">Ver checklist del dia</p>
          </div>
          <span className="text-xl">→</span>
        </Link>

        {!cargando && (
          <div className="mb-5 rounded-2xl border border-line bg-surface p-4">
            <p className="text-xs uppercase tracking-wide text-ink-soft">Monto total prestado</p>
            <p className="money text-2xl font-bold text-brand">S/ {totalPrestado.toFixed(2)}</p>
          </div>
        )}

        <div className="mb-3 flex items-center justify-between">
          <p className="text-sm text-ink-soft">{clientes.length} cliente{clientes.length !== 1 ? 's' : ''}</p>
          <button
            type="button"
            onClick={() => setModalNuevoCliente(true)}
            className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white"
          >
            + Nuevo cliente
          </button>
        </div>

        {!cargando && clientes.length > 0 && (
          <>
            <div className="mb-3 flex rounded-xl border border-line bg-surface p-1">
              <button
                type="button"
                onClick={() => setVista('todos')}
                className={`flex-1 rounded-lg py-2 text-sm font-medium transition-colors ${
                  vista === 'todos' ? 'bg-brand text-white' : 'text-ink-soft'
                }`}
              >
                Todos ({clientes.length})
              </button>
              <button
                type="button"
                onClick={() => setVista('pendientes')}
                className={`flex-1 rounded-lg py-2 text-sm font-medium transition-colors ${
                  vista === 'pendientes' ? 'bg-brand text-white' : 'text-ink-soft'
                }`}
              >
                Pendientes ({clientesConPendiente.size})
              </button>
            </div>

            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre, DNI o celular…"
              className="mb-3 w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink placeholder:text-ink-soft/60 outline-none focus-visible:border-brand"
            />

            <select
              value={filtroEstado}
              onChange={(e) => setFiltroEstado(e.target.value)}
              className="mb-4 w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink outline-none focus-visible:border-brand"
            >
              <option value="">Todos los estados</option>
              {Object.entries(ESTADO_CLIENTE_LABELS).map(([valor, label]) => (
                <option key={valor} value={valor}>{label}</option>
              ))}
            </select>
          </>
        )}

        {cargando && <p className="text-ink-soft">Cargando...</p>}

        {!cargando && clientes.length === 0 && (
          <div className="rounded-2xl border border-dashed border-line p-8 text-center text-ink-soft">
            <p className="text-lg mb-1">Sin clientes aun</p>
            <p className="text-sm">Toca "+ Nuevo cliente" para registrar el primero.</p>
          </div>
        )}

        {(() => {
          const clientesDeLaVista =
            vista === 'pendientes' ? clientes.filter((c) => clientesConPendiente.has(c.id)) : clientes

          if (!cargando && vista === 'pendientes' && clientesDeLaVista.length === 0) {
            return (
              <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-ink-soft">
                No tenes ninguna solicitud pendiente de aprobacion.
              </div>
            )
          }

          const clientesFiltrados = clientesDeLaVista.filter((c) => {
            if (filtroEstado && c.estado !== filtroEstado) return false
            const q = busqueda.trim().toLowerCase()
            if (!q) return true
            return [c.nombre,c.dni,c.telefono].some(v=>String(v??'').toLowerCase().includes(q))
          })

          if (!cargando && (busqueda || filtroEstado) && clientesFiltrados.length === 0) {
            return (
              <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-ink-soft">
                {busqueda
                  ? `No se encontro ningun cliente con "${busqueda}".`
                  : `Ningun cliente esta como "${ESTADO_CLIENTE_LABELS[filtroEstado]}".`}
              </div>
            )
          }

          // La pestaña "Pendientes" siempre muestra todos - plegarlos detras
          // de un acordeon iria justo en contra del motivo de esta pestaña.
          const hayMasDeTres =
            vista === 'todos' && !busqueda.trim() && !filtroEstado && clientesFiltrados.length > 3
          const clientesVisibles =
            hayMasDeTres && !expandido ? clientesFiltrados.slice(0, 3) : clientesFiltrados

          return (
            <>
              <ul className="space-y-3">
                {clientesVisibles.map((c) => {
                  const linkWhatsapp = construirLinkWhatsapp(c.telefono)

                  return (
                    <li key={c.id} className="flex items-center gap-2">
                      <Link
                        to={`/clientes/${c.id}`}
                        className={`flex flex-1 min-w-0 items-center justify-between rounded-2xl border border-line border-l-4 p-4 active:bg-paper transition-colors ${
                          ESTADO_CLIENTE_STYLES[c.estado]?.border || ''
                        } ${ESTADO_CLIENTE_STYLES[c.estado]?.bg || 'bg-surface'}`}
                      >
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 min-w-0 font-medium text-ink">
                            {clientesConPendiente.has(c.id) && (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full bg-gold animate-pulse"
                                title="Tiene una solicitud pendiente de aprobacion"
                              />
                            )}
                            <span className="truncate">{c.nombre}</span>
                          </p>
                          <p className="text-sm text-ink-soft">DNI {c.dni}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <EtiquetaEstadoCliente estado={c.estado} />
                          <span className="text-ink-soft text-lg">›</span>
                        </div>
                      </Link>
                      {/* Fuera del Link a proposito: un <a> no puede contener
                          otro <a> (mismo patron que BotonOfrecerRenovacion en
                          DetalleCliente.jsx). */}
                      {linkWhatsapp && (
                        <a
                          href={linkWhatsapp}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`Ubicar a ${c.nombre} por WhatsApp`}
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-success/30 bg-success-soft text-success active:scale-95 transition-transform"
                        >
                          <WhatsappIcon className="h-6 w-6" />
                        </a>
                      )}
                    </li>
                  )
                })}
              </ul>

              {hayMasDeTres && (
                <button
                  type="button"
                  onClick={() => setExpandido((v) => !v)}
                  className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-surface py-2.5 text-sm font-medium text-ink-soft active:scale-[0.99] transition-transform"
                >
                  {expandido ? 'Ver menos' : `Ver ${clientesFiltrados.length - 3} mas`}
                  <span className={`text-xs transition-transform ${expandido ? 'rotate-180' : ''}`}>
                    ▼
                  </span>
                </button>
              )}
            </>
          )
        })()}
        </>}
      </main>

      {modalNuevoCliente && (
        <RegistroCliente
          onCerrar={() => setModalNuevoCliente(false)}
          onGuardado={() => {
            setModalNuevoCliente(false)
            cargar()
          }}
        />
      )}
    </div>
  )
}
