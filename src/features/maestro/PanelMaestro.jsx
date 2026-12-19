import { PreferenciasPantalla, MenuPantalla } from '../shared/PreferenciasPantalla'
import { useEffect, useState } from 'react'
import { Link, useSearchParams, useNavigate } from 'react-router-dom'
import { AvatarBusqueda } from '../shared/AvatarBusqueda'
import { VisorFoto } from '../shared/VisorFoto'
import { collection, collectionGroup, query, where, onSnapshot, getDocs } from 'firebase/firestore'
import { db } from '../../config/firebase'
import { logout } from '../../services/authService'
import { useAuth } from '../../context/AuthContext'
import {
  estadoNotificaciones,
  activarNotificacionesPush,
  escucharNotificacionesEnPrimerPlano,
} from '../../services/notificacionesPushService'
import { ESTADO_SOLICITUD, ESTADO_CUOTA, solicitudEstaAprobada } from '../../models/prestamo'
import TabCobranza from './tabs/TabCobranza'
import TabComisionistas from './tabs/TabComisionistas'
import TabSolicitudesCredito from './tabs/TabSolicitudesCredito'
import TabMiCartera from './tabs/TabMiCartera'
import TabReportesCaja from './tabs/TabReportesCaja'
import TabAjustes from './tabs/TabAjustes'
import CentroVencimientos from './CentroVencimientos'


const TABS = [
  { id: 'inicio', label: 'Inicio' },
  { id: 'vencimientos', label: 'Centro de cobranzas' },
  { id: 'comisionistas', label: 'Comisionistas', icon: '🧑‍💼', Componente: TabComisionistas },
  { id: 'solicitudes', label: 'Solicitudes', icon: '📝', Componente: TabSolicitudesCredito },
  { id: 'clientes', label: 'Clientes', icon: '👥', Componente: TabCobranza },
  { id: 'mi-cartera', label: 'Mi Cartera', icon: '🧑‍💻', Componente: TabMiCartera },
  { id: 'reportes', label: 'Centro financiero', icon: '📊', Componente: TabReportesCaja },
  { id: 'ajustes', label: 'Configuración', icon: '⚙️', Componente: TabAjustes },
]


const MENU_MAESTRO=[
  {...TABS.find(t=>t.id==='inicio'),icono:'home'},
  ...['clientes','mi-cartera','comisionistas','solicitudes'].map((id,i)=>({...TABS.find(t=>t.id===id),grupo:'Gestión de cartera',icono:['users','wallet','briefcase','clipboard'][i]})),
  {...TABS.find(t=>t.id==='vencimientos'),grupo:'Cobranzas',icono:'calendar'},
  {id:'conciliacion',label:'Conciliación de caja',grupo:'Cobranzas',icono:'shield'},
  {...TABS.find(t=>t.id==='reportes'),grupo:'Finanzas',icono:'chart'},
  {id:'comisiones',label:'Comisiones',grupo:'Finanzas',icono:'wallet'},
  {id:'movimientos',label:'Movimientos y reportes',grupo:'Finanzas',icono:'clipboard'},
  {...TABS.find(t=>t.id==='ajustes'),grupo:'Administración',icono:'settings'}
]
function normalizarBusqueda(valor) {
  return String(valor ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

function BuscadorGlobalClientes({ maestroId }) {
  const [texto, setTexto] = useState('')
  const [fotoAmpliada,setFotoAmpliada]=useState(null)
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(false)
  const [intento, setIntento] = useState(0)
  const [limite, setLimite] = useState(20)
  const termino = normalizarBusqueda(texto)
  const buscar = termino.length >= 2

  // Una lectura por visita al inicio, únicamente al empezar a buscar.
  useEffect(() => {
    if (!buscar || datos || !maestroId) return
    let vigente = true
    Promise.all([
      getDocs(collection(db, 'clientes')),
      getDocs(query(collection(db, 'usuarios'), where('role', '==', 'collector'))),
    ]).then(([clientes, usuarios]) => {
      if (!vigente) return
      const nombres = new Map(usuarios.docs.map(d => [d.id, d.data().nombre]))
      setDatos(clientes.docs.map(d => {
        const cl = d.data()
        return { id: d.id, nombre: cl.nombre, dni: cl.dni, telefono: cl.telefono, fotoUrl: cl.fotoUrl,
          comisionista: cl.comisionistaId === maestroId ? 'Mi cartera (Maestro)' : nombres.get(cl.comisionistaId) || 'Comisionista no identificado' }
      }))
    }).catch(() => { if (vigente) setError(true) })
    return () => { vigente = false }
  }, [buscar, datos, maestroId, intento])

  const digitos = termino.replace(/\D/g, '')
  const numerico = /^[\d+\s().-]+$/.test(termino) && digitos.length >= 2
  const resultados = buscar && datos ? datos.filter(cl =>
    termino.split(/\s+/).every(palabra=>normalizarBusqueda(cl.nombre).includes(palabra)) ||
    (numerico && [cl.dni, cl.telefono].some(v => String(v ?? '').replace(/\D/g, '').includes(digitos)))
  ).sort((a,b) => String(a.nombre ?? '').localeCompare(String(b.nombre ?? ''), 'es')) : []

  return (
    <section className="mb-6 rounded-2xl border border-line bg-surface p-4 shadow-sm">
      <label htmlFor="buscador-global-clientes" className="mb-2 block text-sm font-bold text-ink">Buscar cliente</label>
      <div className="flex items-center gap-2 rounded-xl border border-line bg-paper px-3">
        <span aria-hidden="true">🔍</span>
        <input id="buscador-global-clientes" type="search" autoComplete="off" value={texto}
          onChange={e => { setTexto(e.target.value); setLimite(20); if(error) {setError(false);setIntento(n=>n+1)} }}
          placeholder="DNI, nombre o celular"
          className="min-w-0 flex-1 bg-transparent py-3 text-sm text-ink outline-none" />
        {texto && <button type="button" aria-label="Limpiar búsqueda" onClick={()=>{setTexto('');setLimite(20)}} className="text-ink-soft px-1">✕</button>}
      </div>
      {buscar && error && <div role="alert" className="mt-3 text-sm text-danger">No se pudo cargar la cartera. <button type="button" onClick={()=>{setError(false);setIntento(n=>n+1)}} className="underline">Reintentar</button></div>}
      {buscar && !error && !datos && <p role="status" className="mt-3 text-sm text-ink-soft">Buscando clientes…</p>}
      {buscar && datos && !error && <>
        <p role="status" className="mt-3 text-xs text-ink-soft">{resultados.length} resultado(s)</p>
        <div className="mt-2 divide-y divide-line">
          {resultados.slice(0,limite).map(cl => <div key={cl.id} className="flex items-center gap-3 py-3">
            <AvatarBusqueda cliente={cl} onVer={setFotoAmpliada}/>
            <Link to={'/clientes/'+cl.id} className="flex min-w-0 flex-1 items-center justify-between gap-2">
              <div className="min-w-0"><p className="break-words font-semibold text-ink">{cl.nombre || 'Sin nombre'}</p><p className="mt-1 text-xs font-semibold text-brand">Comisionista: {cl.comisionista}</p></div>
              <span className="shrink-0 rounded-lg bg-brand-soft px-3 py-2 text-xs font-bold text-brand">Abrir ficha ›</span>
            </Link></div>)}
        </div>
        {!resultados.length && <p className="py-3 text-sm text-ink-soft">No se encontraron clientes.</p>}
        {resultados.length > limite && <button type="button" className="mt-2 text-sm font-semibold text-brand" onClick={()=>setLimite(n=>n+20)}>Ver más resultados</button>}
      </>}
      {fotoAmpliada&&<VisorFoto url={fotoAmpliada.url} titulo={fotoAmpliada.titulo} onCerrar={()=>setFotoAmpliada(null)}/>}
    </section>
  )
}

export default function PanelMaestro() {
  const { usuarioAuth } = useAuth()
  const navigate=useNavigate()
  const [params,setParams]=useSearchParams()
  const [tabGuardada, setTab] = useState(() => {
    try { const id=localStorage.getItem('prestamos:tabMaestro'); return TABS.some(t=>t.id===id)?id:'inicio' } catch { return 'inicio' }
  })
  const vistaUrl=params.get('vista')
  const tabActiva=TABS.some(t=>t.id===vistaUrl)?vistaUrl:tabGuardada
  function setTabActiva(id) {
    if(id==='conciliacion'){navigate('/conciliacion');return}
    if(id==='comisiones'||id==='movimientos'){setTab('reportes');setParams({vista:'reportes',modulo:id==='comisiones'?'comision':'movimientos'},{replace:true});return}
    setTab(id)
    setParams(prev=>{const next=new URLSearchParams(prev);next.set('vista',id);next.delete('modulo');return next},{replace:true})
    try { localStorage.setItem('prestamos:tabMaestro', id) } catch { /* storage unavailable */ }
  }
  const [resumenAbierto,setResumenAbierto]=useState(false)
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
    <div className="panel-maestro panel-adaptable min-h-screen bg-paper pb-10">
      <MenuPantalla items={MENU_MAESTRO.map(t=>({...t,contador:t.id==='solicitudes'?pendientes.solicitudes:t.id==='conciliacion'?pendientes.cobros+pendientes.recalendarizaciones:0}))} activo={tabActiva==='reportes'&&params.get('modulo')==='comision'?'comisiones':tabActiva==='reportes'&&params.get('modulo')==='movimientos'?'movimientos':tabActiva} onSelect={setTabActiva}/>
      {tab.id==='clientes' ? <header className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2.5"><h1 className="text-lg font-extrabold text-ink">Clientes</h1><div className="flex items-center gap-2"><button type="button" onClick={()=>setTabActiva('inicio')} className="flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink-soft"><span aria-hidden="true">‹</span> Volver</button><details className="relative"><summary aria-label="Opciones de pantalla y sesión" className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-lg border border-line text-lg font-bold text-ink-soft">⋯</summary><div className="absolute right-0 top-full z-40 mt-2 min-w-[170px] space-y-2 rounded-xl border border-line bg-surface p-3 shadow-lg"><p className="text-xs font-semibold text-ink-soft">Vista de pantalla</p><PreferenciasPantalla compacto/><button type="button" onClick={()=>logout()} className="w-full rounded-lg border border-line px-3 py-2 text-left text-xs font-semibold text-ink-soft">Cerrar sesión</button></div></details></div></header> : <header className="flex items-center justify-between border-b border-line bg-surface px-4 py-3">
        <h1 className="text-base font-extrabold text-ink">{tab.label}</h1>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <PreferenciasPantalla compacto/>
          {tab.id !== 'inicio' && <button onClick={()=>setTabActiva('inicio')} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm text-ink-soft active:scale-95">🏠 <span className="text-xs font-medium">Volver</span></button>}
          <button onClick={()=>logout()} className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink-soft">Cerrar sesión</button>
        </div>
      </header>}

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
            <span className="font-semibold">Operaciones por aprobar: </span>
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

      <main className="contenido-adaptable mx-auto max-w-2xl p-4">
        {tab.id === 'inicio' ? <>
          <div className="relative mb-8 overflow-hidden rounded-3xl bg-gradient-to-br from-brand-dark via-brand to-[#0c261d] p-6 text-white shadow-lg">
            <div className="pointer-events-none absolute -right-12 -top-14 h-40 w-40 rounded-full bg-white/10" />
            <div className="pointer-events-none absolute -bottom-16 -left-10 h-32 w-32 rounded-full bg-white/5" />
            <p className="relative text-[11px] font-bold uppercase tracking-[0.2em] text-white/70">Usuario Maestro</p>
            <h1 className="relative mt-1 text-2xl font-extrabold leading-tight">Préstamos Jhairo</h1>
            <p className="relative mt-1 text-sm text-white/80">¿Qué quieres hacer hoy?</p>
          </div>
          <div className="relative -mt-10"><BuscadorGlobalClientes maestroId={usuarioAuth?.uid} />
          </div>
          <section className="mb-5 overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
            <button type="button" onClick={()=>setTabActiva('vencimientos')} className="flex w-full items-center gap-3 rounded-xl bg-brand p-4 text-left text-white shadow-md transition hover:brightness-110 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"><svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" className="shrink-0 text-white"><path d="M21 4H3v13h5l4 4v-4h9zM7 8h10M7 12h7"/></svg><span className="min-w-0 flex-1"><span className="block text-base font-extrabold text-white">Enviar recordatorios a deudores</span><span className="mt-1 block text-xs text-white/90">Selecciona clientes y envía por WhatsApp</span></span><span className="shrink-0 rounded-lg bg-white/20 px-3 py-2 text-sm font-bold text-white">→</span></button>
          </section>
          <section className="mb-5 overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
            <button type="button" aria-expanded={resumenAbierto} aria-controls="resumen-negocio" onClick={()=>setResumenAbierto(v=>!v)} className="flex w-full items-center gap-3 p-4 text-left hover:bg-brand-soft">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" className="shrink-0 text-brand"><path d="M3 3v18h18M7 17v-6m5 6V5m5 12V9"/></svg>
              <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-brand">Resumen general del negocio</span><span className="block text-xs text-ink-soft">Cartera, cobranzas y operaciones pendientes</span></span>
              <span className="rounded-lg bg-brand-soft px-3 py-2 text-xs font-bold text-brand">{resumenAbierto?'Ocultar ⌃':'Ver resumen ⌄'}</span>
            </button>
            {resumenAbierto&&<div id="resumen-negocio" className="border-t border-line p-3 space-y-3"><ResumenInicioMaestro pendientes={pendientes} onSelect={setTabActiva}/>
          <CentroVencimientos maestroId={usuarioAuth?.uid} resumen onAbrir={()=>setTabActiva('vencimientos')} />
          <div className="mb-6 rounded-2xl border border-line bg-surface p-4 shadow-sm">
            <p className="text-xs font-bold text-ink-soft uppercase">Operaciones por revisar</p>
            <p className="money mt-1 text-2xl font-extrabold text-ink">{totalPendientes}</p>
            <p className="mt-1 text-xs text-ink-soft">{pendientes.solicitudes} solicitudes · {pendientes.cobros} cobros · {pendientes.recalendarizaciones} recalendarizaciones</p>
          </div>

            </div>}
          </section>
          <div className="atajos-maestro-movil atajos-adaptables mb-6 grid grid-cols-2 gap-3">
            {TABS.filter(t=>t.id!=='inicio'&&t.id!=='vencimientos').map(t=><button key={t.id} onClick={()=>setTabActiva(t.id)} className="flex flex-col items-start gap-1.5 rounded-2xl border border-line bg-surface p-4 text-left shadow-sm transition-transform active:scale-[0.98]"><span className="flex h-8 items-center text-2xl">{t.icon}</span><span className="text-sm font-bold text-ink">{t.label}</span></button>)}
            <Link to="/conciliacion" className="flex flex-col items-start gap-1.5 rounded-2xl border border-line bg-surface p-4 text-left shadow-sm transition-transform active:scale-[0.98]"><span className="flex h-8 items-center text-2xl">💰</span><span className="text-sm font-bold text-ink">Conciliación de caja</span></Link>
          </div>
        </> : tab.id === 'vencimientos' ? <CentroVencimientos maestroId={usuarioAuth?.uid} /> : <Componente key={tab.id==='reportes'?params.get('modulo')||'resumen':tab.id} moduloInicial={params.get('modulo')}/>}
      </main>
    </div>
  )
}

function ResumenInicioMaestro({pendientes,onSelect}){
 const [datos,setDatos]=useState(null)
 const [error,setError]=useState(false)
 useEffect(()=>{
  let activo=true
  Promise.all([getDocs(collection(db,'clientes')),getDocs(collection(db,'prestamos'))]).then(([cs,ps])=>{
   if(!activo)return
   const aprobados=ps.docs.map(d=>d.data()).filter(solicitudEstaAprobada)
   const vigentes=aprobados.filter(p=>!p.renovado&&!(Number(p.totalCuotas)>0&&Number(p.cuotasPagadas||0)>=Number(p.totalCuotas)))
   setDatos({clientes:cs.size,activos:vigentes.length,cancelados:aprobados.filter(p=>!p.renovado&&Number(p.totalCuotas)>0&&Number(p.cuotasPagadas||0)>=Number(p.totalCuotas)).length,capital:vigentes.reduce((s,p)=>s+Number(p.montoPrestado||0),0)})
  }).catch(()=>{if(activo)setError(true)})
  return()=>{activo=false}
 },[])
 const moneda=n=>new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(n)
 return <section className="mb-4 space-y-3"><div><h2 className="text-lg font-extrabold">Resumen del negocio</h2><p className="text-xs text-ink-soft">Indicadores de cartera y operaciones pendientes.</p></div><div className="resumen-maestro-grid grid grid-cols-2 gap-3">{[
 ['Clientes registrados',datos?.clientes,'clientes'],['Préstamos activos',datos?.activos,'clientes'],['Capital original de activos',datos?moneda(datos.capital):null,'reportes'],['Préstamos cancelados',datos?.cancelados,'clientes'],['Solicitudes por aprobar',pendientes.solicitudes,'solicitudes'],['Cobros por verificar',pendientes.cobros,'conciliacion']
 ].map(([label,v,id])=><button type="button" key={label} onClick={()=>onSelect(id)} className="rounded-xl border border-line bg-surface p-4 text-left"><p className="text-xs font-semibold text-ink-soft">{label}</p><p className="money mt-2 text-xl font-extrabold text-brand">{v??'—'}</p></button>)}</div>{error&&<p className="text-xs text-danger">No se pudo consultar el resumen de cartera.</p>}<p className="text-xs text-ink-soft">El capital original de préstamos activos no equivale al saldo pendiente ni al dinero disponible en caja.</p></section>
}
