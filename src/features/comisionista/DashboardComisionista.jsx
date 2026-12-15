import { PreferenciasPantalla, MenuPantalla } from '../shared/PreferenciasPantalla'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { listarClientesPorComisionista } from '../../services/clientesService'
import { listarPrestamosPorComisionista } from '../../services/prestamosService'
import { logout } from '../../services/authService'
import { EtiquetaEstadoCliente } from '../shared/EtiquetaEstadoCliente'
import { construirLinkWhatsapp } from '../../utils/whatsapp'
import { WhatsappIcon } from '../shared/WhatsappIcon'
import RegistroCliente from './RegistroCliente'
import { AvatarBusqueda } from '../shared/AvatarBusqueda'
import { VisorFoto } from '../shared/VisorFoto'
import RegistroPrestamo from './RegistroPrestamo'
import CentroVencimientos from '../maestro/CentroVencimientos'
import {
  solicitudEstaAprobada,
  ESTADO_SOLICITUD,
} from '../../models/prestamo'

export default function DashboardComisionista() {
  const { usuarioAuth, perfil } = useAuth()
  const [params,setParams]=useSearchParams()
  const pantalla=['clientes','solicitudes','vencimientos','nuevo-prestamo','ajustes'].includes(params.get('vista'))?params.get('vista'):'inicio'
  const busqueda=params.get('q')||''
  function setPantalla(v){setParams(prev=>{const next=new URLSearchParams(prev);if(v==='inicio')next.delete('vista');else next.set('vista',v);return next},{replace:true})}
  function setBusqueda(v){setParams(prev=>{const next=new URLSearchParams(prev);if(v)next.set('q',v);else next.delete('q');return next},{replace:true})}
  function abrirPantalla(v, limpiar=false){setParams(prev=>{const next=new URLSearchParams(prev);if(v==='inicio')next.delete('vista');else next.set('vista',v);if(limpiar)next.delete('q');return next},{replace:true})}
  const [clientes, setClientes] = useState([])
  const [fotoAmpliada,setFotoAmpliada]=useState(null)
  const [totalPrestado, setTotalPrestado] = useState(0)
  const [cargando, setCargando] = useState(true)
  // Lista larga = mucho scroll para llegar al buscador de arriba. Se
  // muestran solo los primeros 3 y el resto queda plegado atras de un
  // acordeon (no aplica mientras hay una busqueda activa: ahi se
  // quieren ver TODOS los resultados que matchean).
  // Con muchos clientes, encontrar a mano cuales tienen una solicitud
  // pendiente (mas alla del punto parpadeante) se vuelve dificil - esta
  // pestaña filtra la lista a solo esos.
  // Filtro por estado de pago (buen pagador / con retrasos / moroso),
  // combinable con la busqueda y con cualquiera de las dos pestañas.
  // Clientes con al menos una solicitud pendiente de aprobacion del
  // Maestro — se les marca un punto parpadeante en la lista para que el
  // comisionista note de un vistazo cuales tiene que revisar, sin entrar
  // uno por uno.
  const [clientesConPendiente, setClientesConPendiente] = useState(new Set())
  // "+ Nuevo cliente" abre este formulario como modal encima de esta
  // misma pantalla, y al guardar se vuelve a cargar() la lista sin
  // navegar a ningun lado.
  const [modalNuevoCliente, setModalNuevoCliente] = useState(false)
  const [clientePrestamo,setClientePrestamo]=useState(null)
  const [avisoPrestamo,setAvisoPrestamo]=useState('')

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
    <div className="panel-adaptable min-h-screen bg-paper pb-10">
      <MenuPantalla activo={pantalla} onSelect={id=>abrirPantalla(id,true)} items={[{id:"inicio",label:"Inicio",icon:"⌂"},{id:"clientes",label:"Mis clientes",icon:"👥"},{id:"nuevo-prestamo",label:"Nuevo préstamo",icon:"💵"},{id:"solicitudes",label:"Solicitudes",icon:"📝"},{id:"vencimientos",label:"Cobranzas",icon:"📅"},{id:"ajustes",label:"Configuración",icon:"⚙"}]}/>
      {pantalla==='clientes'?<header className="flex items-center border-b border-line bg-surface px-4 py-3"><button type="button" aria-label="Volver al inicio" onClick={()=>{abrirPantalla('inicio',true)}} className="rounded-lg border border-line px-3 py-2 text-lg text-ink-soft">←</button></header>:<>      <header className="flex items-center justify-between border-b border-line bg-surface px-4 py-4">
        <div>
          <p className="font-mono text-xs tracking-widest text-ink-soft uppercase">
            Comisionista
          </p>
          <h1 className="text-lg font-semibold text-ink">{perfil?.nombre}</h1>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <PreferenciasPantalla compacto/>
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
      </header></>}


      <main className="contenido-adaptable mx-auto max-w-2xl px-4 py-6">
        {pantalla !== 'inicio' && pantalla !== 'clientes' && <button type="button" onClick={()=>setPantalla('inicio')} className="mb-4 rounded-lg border border-line px-3 py-2 text-sm text-ink-soft">🏠 Volver al inicio</button>}
        {pantalla==='ajustes'&&<PreferenciasPantalla/>}
        {pantalla==='inicio' && <>
          <div className="relative mb-4 overflow-hidden rounded-3xl bg-gradient-to-br from-brand-dark via-brand to-[#0c261d] p-6 text-white shadow-lg">
            <p className="text-xs font-bold uppercase tracking-widest text-white/70">Usuario comisionista</p>
            <h2 className="mt-1 text-2xl font-extrabold">Préstamos Jhairo</h2>
            <p className="mt-1 text-sm text-white/80">{perfil?.nombre} · Mi cartera</p>
          </div>
          <div className="mb-4 rounded-2xl border border-line bg-surface p-3 shadow-sm">
            <label className="text-xs font-bold text-ink-soft">Buscar en mi cartera</label>
            <input type="search" value={busqueda} onChange={e=>setBusqueda(e.target.value)} placeholder="DNI, nombre o celular" className="mt-2 w-full rounded-xl border border-line bg-paper p-3 text-sm"/>
            {busqueda.trim().length>=2&&<div className="mt-2 divide-y divide-line">{clientes.filter(c=>[c.nombre,c.dni,c.telefono].some(v=>String(v??'').toLowerCase().includes(busqueda.trim().toLowerCase()))).slice(0,8).map(c=><div key={c.id} className="flex items-center gap-3 py-2.5"><AvatarBusqueda cliente={c} onVer={setFotoAmpliada}/><Link to={'/clientes/'+c.id} state={{volverVista:'clientes',volverBusqueda:busqueda}} className="flex min-w-0 flex-1 items-center gap-2"><span className="min-w-0 flex-1"><span className="block break-words text-sm font-semibold text-ink">{c.nombre||'Sin nombre'}</span><span className="mt-1 block"><EtiquetaEstadoCliente estado={c.estado}/></span></span><span className="text-ink-soft">›</span></Link></div>)}<button type="button" onClick={()=>{setPantalla('clientes')}} className="py-2 text-xs font-semibold text-brand">Ver todos los resultados</button></div>}
          </div>
          
          <CentroVencimientos maestroId={usuarioAuth?.uid} soloCartera resumen onAbrir={()=>setPantalla('vencimientos')}/>
          {!cargando&&<div className="mb-4 rounded-2xl border border-line bg-surface p-4"><p className="text-xs text-ink-soft">Monto total prestado</p><p className="money text-xl font-extrabold text-brand">S/ {totalPrestado.toFixed(2)}</p></div>}
          <div className="atajos-adaptables grid grid-cols-2 gap-3">
            {[
              ['👥','Mis clientes',()=>{abrirPantalla('clientes',true)}],
              ['➕','Nuevo cliente',()=>setModalNuevoCliente(true)],
              ['💵','Nuevo préstamo',()=>{setAvisoPrestamo('');abrirPantalla('nuevo-prestamo',true)}],
              ['📝','Solicitudes ('+clientesConPendiente.size+')',()=>{abrirPantalla('solicitudes',true)}],
            ].map(([icon,label,accion])=><button key={label} type="button" onClick={accion} className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-surface p-4 text-left shadow-sm"><span className="text-2xl">{icon}</span><span className="text-sm font-bold">{label}</span></button>)}
            <Link to="/checklist-dia" className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-surface p-4 shadow-sm"><span className="text-2xl">📋</span><span className="text-sm font-bold">Cobros del día</span></Link>
            <button type="button" onClick={()=>setPantalla("ajustes")} className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-surface p-4 shadow-sm"><span className="text-2xl">⚙️</span><span className="text-sm font-bold">Configuración de pantalla</span></button>
          </div>
        </>}
        {pantalla==='vencimientos' && <CentroVencimientos maestroId={usuarioAuth?.uid} soloCartera />}
        {pantalla==='nuevo-prestamo' && <section className="space-y-3">
          <div><h2 className="text-xl font-extrabold text-ink">Nuevo préstamo</h2><p className="text-sm text-ink-soft">Selecciona un cliente de tu cartera para registrar una solicitud.</p></div>
          {avisoPrestamo&&<p role="status" className="rounded-xl bg-brand-soft p-3 text-sm font-semibold text-brand">{avisoPrestamo}</p>}
          <input type="search" aria-label="Buscar cliente para préstamo" value={busqueda} onChange={e=>setBusqueda(e.target.value)} placeholder="Nombre, DNI o celular" className="w-full rounded-xl border border-line bg-surface p-3 text-sm"/>
          {cargando?<p className="text-sm text-ink-soft">Cargando clientes…</p>:(()=>{
            const normalizar=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()
            const q=normalizar(busqueda)
            const lista=clientes.filter(c=>c.comisionistaId===usuarioAuth?.uid&&[c.nombre,c.dni,c.telefono].some(v=>normalizar(v).includes(q)))
            return lista.length?<ul className="space-y-2">{lista.map(c=><li key={c.id}><button type="button" onClick={()=>{setAvisoPrestamo('');setClientePrestamo(c)}} className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface p-3 text-left"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft font-bold text-brand">{(c.nombre||'?').trim().charAt(0).toUpperCase()}</span><span className="min-w-0 flex-1"><span className="block break-words text-sm font-semibold text-ink">{c.nombre||'Sin nombre'}</span><span className="mt-1 block"><EtiquetaEstadoCliente estado={c.estado}/></span></span><span className="shrink-0 text-xs font-bold text-brand">Elegir ›</span></button></li>)}</ul>:<div className="rounded-xl border border-line p-4 text-center text-sm text-ink-soft">{q?'No se encontraron clientes.':'No tienes clientes registrados.'}</div>
          })()}
          <button type="button" onClick={()=>setModalNuevoCliente(true)} className="w-full rounded-xl border border-brand/30 bg-brand-soft p-3 text-sm font-bold text-brand">+ Registrar nuevo cliente</button>
        </section>}
        {(pantalla==='clientes'||pantalla==='solicitudes') && <section className="space-y-4">
          <div className="flex items-end justify-between gap-3">
            <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand">Mi cartera</p><h2 className="mt-1 text-2xl font-extrabold tracking-tight text-ink">{pantalla==='solicitudes'?'Solicitudes pendientes':'Mis clientes'}</h2></div>
            <span className="shrink-0 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink-soft">{cargando?'…':(pantalla==='solicitudes'?clientesConPendiente.size:clientes.length)+' clientes'}</span>
          </div>
          <div className="flex items-center gap-2 rounded-2xl border border-line bg-surface px-3 shadow-sm focus-within:border-brand">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-5 w-5 shrink-0 text-ink-soft"><circle cx="11" cy="11" r="7"/><path d="m16 16 4 4" strokeLinecap="round"/></svg>
            <input type="search" aria-label="Buscar cliente" value={busqueda} onChange={e=>setBusqueda(e.target.value)} placeholder="Nombre, DNI o celular" className="min-w-0 flex-1 bg-transparent py-3.5 text-sm text-ink outline-none"/>
            {busqueda&&<button type="button" aria-label="Limpiar búsqueda" onClick={()=>setBusqueda('')} className="px-2 py-2 text-lg text-ink-soft">×</button>}
          </div>
          {cargando?<p role="status" className="text-sm text-ink-soft">Cargando clientes…</p>:(()=>{
            const normalizar=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()
            const q=normalizar(busqueda)
            const lista=clientes.filter(c=>(pantalla!=='solicitudes'||clientesConPendiente.has(c.id))&&[c.nombre,c.dni,c.telefono].some(v=>normalizar(v).includes(q)))
            const grupos=new Map()
            for(const cl of lista){
              const letra=normalizar(cl.nombre).charAt(0).toUpperCase()
              const key=/^[A-Z]$/.test(letra)?letra:'#'
              if(!grupos.has(key))grupos.set(key,[])
              grupos.get(key).push(cl)
            }
            return lista.length?<div className="space-y-4">{q&&<p className="text-xs text-ink-soft">{lista.length} resultado(s)</p>}{[...grupos].map(([letra,items])=><section key={letra} aria-label={'Clientes '+letra}>
              <div className="mb-2 flex items-center gap-2"><span className="text-xs font-extrabold text-brand">{letra}</span><div className="h-px flex-1 bg-line"/><span className="text-[10px] text-ink-soft">{items.length}</span></div>
              <ul className="clientes-adaptables divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">{items.map(c=>{
                const whatsapp=construirLinkWhatsapp(String(c.telefono??''))
                const iniciales=(c.nombre||'?').trim().split(/\s+/).filter(Boolean).slice(0,2).map(n=>n.charAt(0).toUpperCase()).join('')||'?'
                return <li key={c.id} className="flex items-center gap-2 px-3 py-2.5">
                  <button type="button" disabled={!c.fotoUrl} aria-label={'Ampliar foto de '+c.nombre} onClick={()=>setFotoAmpliada({url:c.fotoUrl,titulo:c.nombre})} className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-brand/10 bg-brand-soft text-sm font-extrabold text-brand">
                    {iniciales}{c.fotoUrl&&<img src={c.fotoUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" onError={e=>{e.currentTarget.style.display='none'}}/>}
                  </button>
                  <Link to={'/clientes/'+c.id} state={{volverVista:pantalla==='solicitudes'?'solicitudes':'clientes',volverBusqueda:busqueda}} className="flex min-w-0 flex-1 items-center gap-3 py-1">
                    <span className="min-w-0 flex-1"><span className="block break-words text-sm font-semibold leading-snug text-ink">{c.nombre||'Sin nombre'}</span><span className="mt-1 block"><EtiquetaEstadoCliente estado={c.estado}/></span></span>
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 shrink-0 text-ink-soft"><path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </Link>
                  {whatsapp&&<a href={whatsapp} target="_blank" rel="noopener noreferrer" aria-label={'WhatsApp de '+c.nombre} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-success/20 bg-success-soft text-success"><WhatsappIcon className="h-5 w-5"/></a>}
                </li>
              })}</ul>
            </section>)}</div>:<div className="rounded-2xl border border-dashed border-line bg-surface p-6 text-center"><p className="font-semibold text-ink">{q?'No se encontraron clientes.':pantalla==='solicitudes'?'No hay solicitudes pendientes.':'No hay clientes registrados.'}</p>{q&&<button type="button" onClick={()=>setBusqueda('')} className="mt-2 text-sm font-semibold text-brand">Limpiar búsqueda</button>}</div>
          })()}
        </section>}
      </main>

      {fotoAmpliada&&<VisorFoto url={fotoAmpliada.url} titulo={fotoAmpliada.titulo} onCerrar={()=>setFotoAmpliada(null)}/>}
      {clientePrestamo && pantalla==='nuevo-prestamo' && clientePrestamo.comisionistaId===usuarioAuth?.uid && (
        <RegistroPrestamo key={clientePrestamo.id} clienteId={clientePrestamo.id}
          onCerrar={()=>setClientePrestamo(null)}
          onGuardado={()=>{setClientePrestamo(null);setAvisoPrestamo('Solicitud de préstamo registrada. Consulta su estado en Solicitudes.');cargar()}}
        />
      )}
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
