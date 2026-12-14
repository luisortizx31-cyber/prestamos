import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { collection, collectionGroup, query, where, onSnapshot } from 'firebase/firestore'
import { db } from '../../config/firebase'
import { logout } from '../../services/authService'
import { useAuth } from '../../context/AuthContext'
import {
  estadoNotificaciones,
  activarNotificacionesPush,
  escucharNotificacionesEnPrimerPlano,
} from '../../services/notificacionesPushService'
import { ESTADO_SOLICITUD, ESTADO_CUOTA } from '../../models/prestamo'
import TabCobranza from './tabs/TabCobranza'
import TabComisionistas from './tabs/TabComisionistas'
import TabSolicitudesCredito from './tabs/TabSolicitudesCredito'
import TabMiCartera from './tabs/TabMiCartera'
import TabReportesCaja from './tabs/TabReportesCaja'
import TabAjustes from './tabs/TabAjustes'


const TABS = [
  { id: 'inicio', label: 'Inicio' },
  { id: 'comisionistas', label: 'Comisionistas', icon: '🧑‍💼', Componente: TabComisionistas },
  { id: 'solicitudes', label: 'Solicitudes', icon: '📝', Componente: TabSolicitudesCredito },
  { id: 'clientes', label: 'Clientes', icon: '👥', Componente: TabCobranza },
  { id: 'mi-cartera', label: 'Mi Cartera', icon: '🧑‍💻', Componente: TabMiCartera },
  { id: 'reportes', label: 'Reportes y Caja', icon: '📊', Componente: TabReportesCaja },
  { id: 'ajustes', label: 'Ajustes', icon: '⚙️', Componente: TabAjustes },
]

export default function PanelMaestro() {
  const { usuarioAuth } = useAuth()
  const [tabActiva, setTab] = useState(() => {
    try { const id=localStorage.getItem('prestamos:tabMaestro'); return TABS.some(t=>t.id===id)?id:'inicio' } catch { return 'inicio' }
  })
  function setTabActiva(id) {
    setTab(id)
    try { localStorage.setItem('prestamos:tabMaestro', id) } catch { /* storage unavailable */ }
  }
  const [pendientes, setPendientes] = useState({ solicitudes: 0, cobros: 0, recalendarizaciones: 0 })
  const [estadoPush, setEstadoPush] = useState({ soportado: true, permiso: 'default', activado: false })
  const [activandoPush, setActivandoPush] = useState(false)

  // Se revisa al entrar (no hace falta un listener: el permiso del
  // navegador solo cambia por accion directa del usuario, nunca en
  // segundo plano) si conviene ofrecer activar las notificaciones.
  useEffect(() => {
    async function cargarEstadoPush() {
      setEstadoPush(estadoNotificaciones())
    }
    cargarEstadoPush()
  }, [])

  // Con la pestaña abierta y enfocada, Firebase Messaging no dispara el
  // manejador en segundo plano de src/sw.js — hay que escucharlo aca
  // tambien para no perder los avisos mientras el Maestro esta mirando
  // el panel.
  useEffect(() => {
    let cancelado = false
    let unsubscribe
    escucharNotificacionesEnPrimerPlano().then((unsub) => {
      if (cancelado) unsub()
      else unsubscribe = unsub
    })
    return () => {
      cancelado = true
      unsubscribe?.()
    }
  }, [])

  async function handleActivarPush() {
    setActivandoPush(true)
    try {
      await activarNotificacionesPush(usuarioAuth.uid)
      setEstadoPush(estadoNotificaciones())
    } catch (err) {
      console.error('[PanelMaestro] Error al activar notificaciones push:', err)
      alert('No se pudo activar las notificaciones. Intenta de nuevo mas tarde.')
    } finally {
      setActivandoPush(false)
    }
  }

  // Escuchado en tiempo real (onSnapshot, no getDocs): una solicitud
  // nueva o una que se acaba de aprobar/rechazar actualiza el banner de
  // "Tenes cosas por aprobar" solo, sin que el Maestro tenga que
  // recargar la pantalla para verlo.
  useEffect(() => {
    const unsubSolicitudes = onSnapshot(
      query(collection(db, 'prestamos'), where('estadoSolicitud', '==', ESTADO_SOLICITUD.PENDIENTE)),
      (snap) => setPendientes((p) => ({ ...p, solicitudes: snap.size })),
      (err) => console.error('[PanelMaestro] Error al escuchar solicitudes pendientes:', err)
    )
    const unsubCobros = onSnapshot(
      query(collectionGroup(db, 'cuotas'), where('estado', '==', ESTADO_CUOTA.POR_VERIFICAR)),
      (snap) => setPendientes((p) => ({ ...p, cobros: snap.size })),
      (err) => console.error('[PanelMaestro] Error al escuchar cobros por verificar:', err)
    )
    const unsubRecal = onSnapshot(
      query(collection(db, 'recalendarizaciones'), where('estado', '==', ESTADO_SOLICITUD.PENDIENTE)),
      (snap) => setPendientes((p) => ({ ...p, recalendarizaciones: snap.size })),
      (err) => console.error('[PanelMaestro] Error al escuchar recalendarizaciones pendientes:', err)
    )
    return () => {
      unsubSolicitudes()
      unsubCobros()
      unsubRecal()
    }
  }, [])

  const totalPendientes =
    pendientes.solicitudes + pendientes.cobros + pendientes.recalendarizaciones

  const tab = TABS.find((t) => t.id === tabActiva) ?? TABS[0]
  const Componente = tab.Componente

  return (
    <div className="min-h-screen bg-paper pb-10">
      <header className="flex items-center justify-between border-b border-line bg-surface px-4 py-3">
        <h1 className="text-base font-extrabold text-ink">{tab.label}</h1>
        <div className="flex shrink-0 gap-2">
          {tab.id !== 'inicio' && <button onClick={()=>setTabActiva('inicio')} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm text-ink-soft active:scale-95">🏠 <span className="text-xs font-medium">Volver</span></button>}
          <button onClick={()=>logout()} className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink-soft">Cerrar sesión</button>
        </div>
      </header>

      {estadoPush.soportado && estadoPush.permiso === 'denied' && !estadoPush.activado && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3">
          <span className="text-lg shrink-0">🔕</span>
          <p className="flex-1 min-w-[12rem] text-sm text-ink-soft">
            Las notificaciones quedaron bloqueadas para este sitio. Para activarlas,
            tocá el candado/ⓘ al lado de la direccion del sitio en el navegador →
            Permisos → Notificaciones → Restablecer, y volvé a entrar.
          </p>
        </div>
      )}

      {estadoPush.soportado && estadoPush.permiso !== 'denied' && !estadoPush.activado && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3">
          <span className="text-lg shrink-0">🔔</span>
          <p className="flex-1 min-w-[12rem] text-sm text-ink-soft">
            Activa las notificaciones para enterarte al instante cuando llegue una
            solicitud de prestamo o un cobro nuevo, aunque tengas el celular
            bloqueado.
          </p>
          <button
            onClick={handleActivarPush}
            disabled={activandoPush}
            className="shrink-0 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white active:scale-95 transition-transform disabled:opacity-50"
          >
            {activandoPush ? 'Activando...' : 'Activar notificaciones'}
          </button>
        </div>
      )}

      {totalPendientes > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-b border-gold/30 bg-gold-soft px-4 py-3">
          {/* Puntito parpadeante — llama la atencion sin abrir cada pestaña */}
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-danger opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-danger" />
          </span>

          <p className="flex-1 min-w-[12rem] text-sm text-gold">
            <span className="font-semibold">Tenes cosas por aprobar: </span>
            {[
              pendientes.solicitudes > 0 &&
                `${pendientes.solicitudes} solicitud${pendientes.solicitudes !== 1 ? 'es' : ''} de prestamo`,
              pendientes.cobros > 0 &&
                `${pendientes.cobros} cobro${pendientes.cobros !== 1 ? 's' : ''} por verificar`,
              pendientes.recalendarizaciones > 0 &&
                `${pendientes.recalendarizaciones} recalendarizacion${pendientes.recalendarizaciones !== 1 ? 'es' : ''}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>

          <div className="flex shrink-0 gap-2">
            {pendientes.solicitudes > 0 && (
              <button
                onClick={() => setTabActiva('solicitudes')}
                className="rounded-lg bg-gold px-3 py-1.5 text-xs font-semibold text-white active:scale-95 transition-transform"
              >
                Ver solicitudes
              </button>
            )}
            {(pendientes.cobros > 0 || pendientes.recalendarizaciones > 0) && (
              <Link
                to="/conciliacion"
                className="rounded-lg bg-gold px-3 py-1.5 text-xs font-semibold text-white active:scale-95 transition-transform"
              >
                Ver caja
              </Link>
            )}
          </div>
        </div>
      )}

      <main className="mx-auto max-w-2xl p-4">
        {tab.id === 'inicio' ? <>
          <div className="relative mb-8 overflow-hidden rounded-3xl bg-gradient-to-br from-brand-dark via-brand to-[#0c261d] p-6 text-white shadow-lg">
            <div className="pointer-events-none absolute -right-12 -top-14 h-40 w-40 rounded-full bg-white/10" />
            <div className="pointer-events-none absolute -bottom-16 -left-10 h-32 w-32 rounded-full bg-white/5" />
            <p className="relative text-[11px] font-bold uppercase tracking-[0.2em] text-white/70">Usuario Maestro</p>
            <h1 className="relative mt-1 text-2xl font-extrabold leading-tight">Préstamos Jhairo</h1>
            <p className="relative mt-1 text-sm text-white/80">¿Qué quieres hacer hoy?</p>
          </div>
          <div className="relative -mt-10 mb-6 rounded-2xl border border-line bg-surface p-4 shadow-sm">
            <p className="text-xs font-bold text-ink-soft uppercase">Operaciones por revisar</p>
            <p className="money mt-1 text-2xl font-extrabold text-ink">{totalPendientes}</p>
            <p className="mt-1 text-xs text-ink-soft">{pendientes.solicitudes} solicitudes · {pendientes.cobros} cobros · {pendientes.recalendarizaciones} recalendarizaciones</p>
          </div>
          <div className="mb-6 grid grid-cols-2 gap-3">
            {TABS.filter(t=>t.id!=='inicio').map(t=><button key={t.id} onClick={()=>setTabActiva(t.id)} className="flex flex-col items-start gap-1.5 rounded-2xl border border-line bg-surface p-4 text-left shadow-sm transition-transform active:scale-[0.98]"><span className="flex h-8 items-center text-2xl">{t.icon}</span><span className="text-sm font-bold text-ink">{t.label}</span></button>)}
            <Link to="/conciliacion" className="flex flex-col items-start gap-1.5 rounded-2xl border border-line bg-surface p-4 text-left shadow-sm transition-transform active:scale-[0.98]"><span className="flex h-8 items-center text-2xl">💰</span><span className="text-sm font-bold text-ink">Conciliación de caja</span></Link>
          </div>
        </> : <Componente />}
      </main>
    </div>
  )
}
