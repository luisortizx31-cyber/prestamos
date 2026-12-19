import { useEffect, useMemo, useState } from 'react'
import { ExportarRecordatorios } from '../shared/ExportarRecordatorios'
import { Link } from 'react-router-dom'
import { collection, collectionGroup, query, where, onSnapshot, doc, runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from '../../config/firebase'
import { ESTADO_CUOTA, solicitudEstaAprobada } from '../../models/prestamo'

const GRUPOS = [
  {id:'hoy',label:'Vencen hoy',tono:'bg-gold-soft text-gold'},
  {id:'proximas',label:'Próximos 3 días',tono:'bg-brand-soft text-brand'},
  {id:'leve',label:'1 a 7 días vencidos',tono:'bg-warning-soft text-warning'},
  {id:'medio',label:'8 a 30 días vencidos',tono:'bg-danger-soft text-danger'},
  {id:'grave',label:'Más de 30 días',tono:'bg-danger text-white'},
]
const soles = n => new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(n)
const dia = v => {
  if(v == null) return null
  if(typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v
  const d=v?.toDate ? v.toDate() : new Date(v)
  return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(d) : null
}
const diasEntre = (a,b) => Math.round((Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000)
const grupo = d => d>30?'grave':d>7?'medio':d>0?'leve':d===0?'hoy':d>=-3?'proximas':null
const fecha = s => s.split('-').reverse().join('/')
const sumarDias=(s,n)=>new Date(Date.parse(s+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
const claveCuota=c=>c.prestamo+'/'+c.id+'/'+c.fecha

// Conservar compatibilidad con los avisos anteriores y sus fechas reales.
function fechasAvisadas(registro){
  const fechas={...(registro?.fechasPorCuota||{})}
  const anotar=(claves,valor)=>{
    const d=dia(valor)
    if(!d)return
    for(const k of claves||[])if(!fechas[k]||fechas[k]<d)fechas[k]=d
  }
  for(const h of registro?.historial||[])anotar(h.cuotas,h.fecha)
  anotar(registro?.cuotas,registro?.ultimoEnvio)
  return fechas
}
function proximoAvisoCuota(c,ultimo){
  const previo=sumarDias(c.fecha,-1)
  if(!ultimo||ultimo<previo)return previo
  if(ultimo<c.fecha)return c.fecha
  // Tomar la antigüedad en la fecha del próximo aviso, incluso al cruzar de tramo.
  for(let i=1;i<=7;i++){
    const candidato=sumarDias(ultimo,i)
    const atraso=diasEntre(candidato,c.fecha)
    const frecuencia=atraso<=7?2:atraso<=30?3:7
    if(i>=frecuencia)return candidato
  }
  return sumarDias(ultimo,7)
}
function filaAvisable(f,registro){
  if(!f)return null
  const fechas=fechasAvisadas(registro)
  // Las cuotas de dentro de 2–3 días se conservan en el resumen financiero,
  // pero entran a recordatorios un día antes, salvo avisos previos verificables.
  const cuotas=f.cuotas.filter(c=>c.atraso>=-1||fechas[claveCuota(c)])
  if(!cuotas.length)return null
  const agenda=cuotas.map(c=>({ultimo:fechas[claveCuota(c)]||null,proximo:proximoAvisoCuota(c,fechas[claveCuota(c)])}))
  return {...f,cuotas,saldo:cuotas.reduce((s,c)=>s+c.saldo,0),atraso:Math.max(...cuotas.map(c=>c.atraso)),proximoAviso:agenda.map(a=>a.proximo).sort()[0],ultimoAviso:agenda.map(a=>a.ultimo).filter(Boolean).sort().at(-1)||null}
}

export default function CentroVencimientos({maestroId, resumen=false, onAbrir, soloCartera=false, soloExportar=false, soloRecordatorios=false}) {
  const [fuentes,setFuentes]=useState({})
  const [errores,setErrores]=useState({})
  const [intento,setIntento]=useState(0)
  const [hoy,setHoy]=useState(()=>dia(new Date()))
  const [filtro,setFiltro]=useState(()=>soloCartera||soloExportar||soloRecordatorios?'':new URLSearchParams(window.location.search).get('comisionista')||'')
  const [vista,setVista]=useState('general')
  const [busqueda,setBusqueda]=useState('')
  const [orden,setOrden]=useState('atraso')
  const [expandido,setExpandido]=useState(null)
  const [limite,setLimite]=useState(5)
  const [mensaje,setMensaje]=useState(null)
  const [aviso,setAviso]=useState('')
  const [contactos,setContactos]=useState({})
  const [estadoContactos,setEstadoContactos]=useState('cargando')
  const [filtroContacto,setFiltroContacto]=useState('todos')
  const [guardando,setGuardando]=useState(false)
  const [abiertoWhatsapp,setAbiertoWhatsapp]=useState(false)
  const [historial,setHistorial]=useState(false)
  useEffect(()=>{
    if(resumen||!maestroId)return
    return onSnapshot(collection(db,'usuarios',maestroId,'recordatorios'), snap=>{
      setContactos(Object.fromEntries(snap.docs.map(d=>[d.id,d.data()])))
      setEstadoContactos('listo')
    },()=>setEstadoContactos('error'))
  },[maestroId,resumen])
  const fechaContacto=v=>v?.toDate ? v.toDate().toLocaleString('es-PE',{timeZone:'America/Lima',dateStyle:'short',timeStyle:'short'}) : 'Registrando…'
  const contacto=f=>contactos[f.id]
  const enEspera=f=>estadoContactos==='listo'&&f.proximoAviso>hoy
  const enviadoEn=(f,fecha)=> (contacto(f)?.historial||[]).some(h=>dia(h.fecha)===fecha)||dia(contacto(f)?.ultimoEnvio)===fecha
  const estadoFila=f=>estadoContactos!=='listo'?'Sin verificar':enEspera(f)?(f.ultimoAviso===hoy?'Enviado hoy · ':'')+'Próximo aviso: '+fecha(f.proximoAviso):f.ultimoAviso?'Pendiente de reenvío':'Pendiente'
  async function registrarEnvio(){
    if(!actual||error||estadoContactos!=='listo'||guardando||!abiertoWhatsapp)return
    setGuardando(true)
    try{
      const referencia=doc(db,'usuarios',maestroId,'recordatorios',actual.id)
      const cuotas=abiertoWhatsapp.cuotas
      const fechaEnvio=dia(new Date())
      await runTransaction(db,async tx=>{
        const snap=await tx.get(referencia)
        const anterior=snap.data()||{}
        const evento={fecha:new Date(),grupo:actual.g,cuotas,nombre:actual.nombre,comisionista:actual.comisionista,saldo:abiertoWhatsapp.saldo}
        const fechasPorCuota=Object.fromEntries(Object.entries(fechasAvisadas(anterior)).filter(([,d])=>d>=sumarDias(fechaEnvio,-14)))
        for(const k of cuotas)fechasPorCuota[k]=fechaEnvio
        tx.set(referencia,{ultimoEnvio:serverTimestamp(),total:(anterior.total||0)+1,cuotas:dia(anterior.ultimoEnvio)===fechaEnvio?[...new Set([...(anterior.cuotas||[]),...cuotas])]:cuotas,fechasPorCuota,historial:[evento,...(anterior.historial||[])].slice(0,30)})
      })
      setAbiertoWhatsapp(false)
      setAviso('Envío confirmado por ti y registrado.');setMensaje(null);setExpandido(null)
    }catch{setAviso('No se pudo registrar el envío. Revisa los permisos de Firebase y vuelve a intentar.')}
    finally{setGuardando(false)}
  }
  useEffect(()=>{
    const t=setInterval(()=>setHoy(dia(new Date())),30000)
    return ()=>clearInterval(t)
  },[])
  useEffect(()=>{
    if(!maestroId)return
    const fuentesConsulta={
      clientes:soloCartera?query(collection(db,'clientes'),where('comisionistaId','==',maestroId)):collection(db,'clientes'),
      ...(!soloCartera?{usuarios:query(collection(db,'usuarios'),where('role','==','collector'))}:{}),
      prestamos:soloCartera?query(collection(db,'prestamos'),where('comisionistaId','==',maestroId)):collection(db,'prestamos'),
      cuotas:query(collectionGroup(db,'cuotas'),where('estado','==',ESTADO_CUOTA.PENDIENTE),...(soloCartera?[where('comisionistaId','==',maestroId)]:[]))
    }
    let activo=true
    const cancelaciones=Object.entries(fuentesConsulta).map(([k,q])=>onSnapshot(q,snap=>{
      if(!activo)return
      setFuentes(prev=>({...prev,[k]:snap.docs.map(d=>({ ...d.data(),id:d.id,prestamoPadre:k==='cuotas'?d.ref.parent.parent?.id:null}))}))
      setErrores(prev=>({...prev,[k]:false}))
    },()=>{if(activo)setErrores(prev=>({...prev,[k]:true}))}))
    return ()=>{activo=false;cancelaciones.forEach(fn=>fn())}
  },[maestroId,intento,soloCartera])
  const listo=(soloCartera?['clientes','prestamos','cuotas']:['clientes','usuarios','prestamos','cuotas']).every(k=>Array.isArray(fuentes[k]))
  const error=Object.values(errores).some(Boolean)
  const filas=useMemo(()=>{
    if(!listo)return []
    const clientes=new Map(fuentes.clientes.map(c=>[c.id,c]))
    const prestamos=new Map(fuentes.prestamos.filter(p=>solicitudEstaAprobada(p)&&!p.renovado&&!(p.totalCuotas>0&&p.cuotasPagadas>=p.totalCuotas)).map(p=>[p.id,p]))
    const usuarios=new Map((fuentes.usuarios||[]).map(u=>[u.id,u.nombre]))
    const mapa=new Map()
    for(const c of fuentes.cuotas){
      const p=prestamos.get(c.prestamoPadre),cl=p&&clientes.get(p.clienteId)
      if(!cl || (soloCartera&&(cl.comisionistaId!==maestroId||p.comisionistaId!==maestroId||c.comisionistaId!==maestroId)) || (filtro&&cl.comisionistaId!==filtro) || c.recalendarizacionPendiente)continue
      const f=dia(c.fechaVencimiento)
      if(!f)continue
      const atraso=diasEntre(hoy,f),g=grupo(atraso)
      const saldo=Math.round((Number(c.monto||0)-Number(c.montoPagado||0))*100)/100
      if(!g||!Number.isFinite(saldo)||saldo<=0)continue
      const key=cl.id+'|'+g
      if(!mapa.has(key))mapa.set(key,{id:cl.id,g,nombre:cl.nombre||'Sin nombre',dni:cl.dni,telefono:cl.telefono,comisionista:cl.comisionistaId===maestroId?(soloCartera?'Mi cartera':'Mi cartera (Maestro)'):usuarios.get(cl.comisionistaId)||'Sin identificar',cuotas:[],saldo:0,atraso})
      const item=mapa.get(key)
      item.cuotas.push({fecha:f,saldo,atraso,id:c.id,prestamo:p.id})
      item.saldo+=saldo
      item.atraso=Math.max(item.atraso,atraso)
    }
    return [...mapa.values()].sort((a,b)=>b.atraso-a.atraso||a.nombre.localeCompare(b.nombre,'es'))
  },[fuentes,listo,hoy,filtro,maestroId,soloCartera])
  const normalizar = v => String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()
  const termino=normalizar(busqueda)
  const agrupados=new Map()
  for(const f of filas){
    if(!agrupados.has(f.id))agrupados.set(f.id,{...f,g:'general',cuotas:[],saldo:0})
    const item=agrupados.get(f.id)
    item.cuotas.push(...f.cuotas)
    item.saldo+=f.saldo
    item.atraso=Math.max(item.atraso,f.atraso)
  }
  const general=[...agrupados.values()]
  const totalCuotasRecordatorio=general.reduce((s,f)=>s+f.cuotas.length,0)
  const categoriasPorCliente=new Map()
  for(const f of filas){
    if(!categoriasPorCliente.has(f.id))categoriasPorCliente.set(f.id,new Set())
    categoriasPorCliente.get(f.id).add(f.g)
  }
  const clientesEnVariasCategorias=[...categoriasPorCliente.values()].filter(g=>g.size>1).length
  const aparicionesCategorias=filas.length

  const vencidos=filas.filter(f=>['leve','medio','grave'].includes(f.g))
  const deudoresAgrupados=new Map()
  for(const f of vencidos){
    if(!deudoresAgrupados.has(f.id))deudoresAgrupados.set(f.id,{...f,g:'vencidos',cuotas:[],saldo:0})
    const item=deudoresAgrupados.get(f.id)
    item.cuotas.push(...f.cuotas)
    item.saldo+=f.saldo
    item.atraso=Math.max(item.atraso,f.atraso)
  }
  const baseVista=vista==='general'?general:vista==='vencidos'?[...deudoresAgrupados.values()]:filas.filter(f=>f.g===vista)
  const coincide=f=>!termino||[f.nombre,f.dni,f.telefono,f.comisionista].some(v=>termino.split(/\s+/).every(palabra=>normalizar(v).includes(palabra)))
  // Un cliente vuelve a pendientes al alcanzar la fecha de cualquiera
  // de sus cuotas avisables. Enviados conserva los que esperan el próximo aviso.
  const baseAvisos=baseVista.map(f=>filaAvisable(f,contacto(f))).filter(Boolean)
  const pendientes=baseAvisos.filter(f=>!enEspera(f))
  const enviados=estadoContactos==='listo'?baseAvisos.filter(enEspera):[]
  const visibles=(filtroContacto==='enviados'?enviados:pendientes).filter(coincide).sort((a,b)=>orden==='saldo'?b.saldo-a.saldo:orden==='nombre'?a.nombre.localeCompare(b.nombre,'es'):b.atraso-a.atraso)
  const opcionesExportar=[{id:'general',label:'Todos: vencidos, hoy y próximos 3 días'},{id:'vencidos',label:'Solo vencidos'},...GRUPOS]
  const tituloGrupo=opcionesExportar.find(o=>o.id===vista)?.label||'Todos'
  const datosExportar=visibles.map(f=>({nombre:f.nombre,asesor:f.comisionista,detalle:f.cuotas.slice().sort((a,b)=>a.fecha.localeCompare(b.fecha)).map(c=>fecha(c.fecha)+' · '+soles(c.saldo)).join(' / '),saldo:Math.round(f.saldo*100)/100,estado:estadoFila(f)+' · '+(f.atraso>0?f.atraso+' días de atraso':f.atraso===0?'Vence hoy':'Vence en '+(-f.atraso)+' días')}))
  const tituloExportar=tituloGrupo+(filtroContacto==='enviados'?' · Enviados (en espera)':' · Por contactar')
  const cantidadVencidos=new Set(vencidos.map(f=>f.id)).size
  const saldoVencido=vencidos.reduce((s,f)=>s+f.saldo,0)
  const cantidadHoy=new Set(filas.filter(f=>f.g==='hoy').map(f=>f.id)).size
  const cantidadProximos=new Set(filas.filter(f=>f.g==='proximas').map(f=>f.id)).size
  function preparar(f){
    const detalle=f.cuotas.slice().sort((a,b)=>a.fecha.localeCompare(b.fecha)).map(c=>fecha(c.fecha)+' · '+soles(c.saldo)+' · '+(c.atraso>0?c.atraso+' días de atraso':c.atraso===0?'vence hoy':'vence en '+(-c.atraso)+' días')).join('\n')
    setMensaje({id:f.id,g:f.g,texto:'Hola, '+f.nombre+'. Le compartimos el recordatorio de sus cuotas pendientes:\n'+detalle+'\nImporte pendiente de estas cuotas: '+soles(f.saldo)+'. Si ya realizó algún pago, comuníquese con su asesor para verificarlo. Gracias.'})
    setAviso('');setAbiertoWhatsapp(false);setHistorial(false)
  }
  const filaActual=mensaje&&(mensaje.g==='general'?general:mensaje.g==='vencidos'?[...deudoresAgrupados.values()]:filas).find(f=>f.id===mensaje.id&&f.g===mensaje.g)
  const actual=filaActual?filaAvisable(filaActual,contacto(filaActual)):null
  const celular = String(actual?.telefono ?? '').replace(/\D/g,'')
  const numeroWhatsApp = /^9\d{8}$/.test(celular) ? '51'+celular : /^519\d{8}$/.test(celular) ? celular : null
  const selectorGrupo=<label className="block text-xs font-bold text-ink-soft">Vencimiento<select value={vista} onChange={e=>{setVista(e.target.value);setLimite(5);setExpandido(null);setMensaje(null)}} className="mt-1 w-full rounded-xl border border-line bg-paper p-3 text-sm">{opcionesExportar.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
  const panelExportar=<ExportarRecordatorios key={JSON.stringify([vista,filtro,busqueda,orden,filtroContacto,hoy,datosExportar])} titulo={tituloExportar} fecha={fecha(hoy)} filas={datosExportar} historial={false}/>
  if(resumen)return <section className="mb-4 rounded-2xl border border-line bg-surface p-4 shadow-sm space-y-3">
    <div className="flex items-center justify-between"><h2 className="font-extrabold text-ink">Resumen de cobranzas</h2><span aria-hidden="true">📅</span></div>
    {error?<p className="text-xs text-danger">No se pudo verificar la cartera.</p>:!listo?<p className="text-sm text-ink-soft">Consultando vencimientos…</p>:<>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-gold-soft p-3 text-gold"><p className="text-xs font-bold">Vencen hoy</p><p className="text-2xl font-extrabold">{cantidadHoy}</p><p className="text-xs">Clientes</p></div>
        <div className="rounded-xl bg-danger-soft p-3 text-danger"><p className="text-xs font-bold">Clientes vencidos</p><p className="text-2xl font-extrabold">{cantidadVencidos}</p><p className="text-xs">Por atender</p></div>
      </div>
      <div><p className="text-xs font-semibold text-ink-soft">Saldo total vencido</p><p className="money text-xl font-extrabold text-danger">{soles(saldoVencido)}</p><p className="mt-1 text-xs text-ink-soft">{cantidadProximos} clientes con vencimiento en los próximos 3 días</p></div>
    </>}
    <button type="button" onClick={onAbrir} className="w-full rounded-xl bg-brand py-3 text-sm font-bold text-white">Gestionar vencimientos ›</button>
  </section>
  return <section className="mb-6 rounded-2xl border border-line bg-surface p-4 shadow-sm space-y-3">
    <header className="rounded-2xl bg-brand p-4 text-white sm:p-6"><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold uppercase tracking-widest text-white/80">Gestión de cobranzas</p><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 shrink-0 text-white/90"><path d="M3 5h18v16H3z M7 2v6 M17 2v6 M3 11h18"/></svg></div><h2 className="mt-2 text-2xl font-extrabold uppercase leading-tight tracking-tight sm:text-3xl">{soloRecordatorios?"Recordatorios de pago":"Centro de vencimientos"}</h2><p className="mt-2 text-xs text-white/80">{soloCartera?'Mi cartera':'Cartera general'} · {fecha(hoy)}</p></header>
    {!soloCartera&&<label className="block text-xs font-semibold text-ink-soft">Comisionista<select value={filtro} onChange={e=>{setFiltro(e.target.value);setLimite(5);setMensaje(null)}} className="mt-1 w-full rounded-xl border border-line bg-paper p-2.5 text-sm text-ink"><option value="">Todos los comisionistas</option><option value={maestroId}>Mi cartera (Maestro)</option>{(fuentes.usuarios||[]).map(u=><option key={u.id} value={u.id}>{u.nombre||'Sin nombre'}</option>)}</select></label>}
    {error ? <div role="alert" className="rounded-xl bg-danger-soft p-3 text-sm text-danger">No se pudo verificar toda la cartera. <button type="button" className="underline" onClick={()=>{setFuentes({});setErrores({});setIntento(n=>n+1)}}>Reintentar</button></div> : !listo ? <p className="text-sm text-ink-soft">Consultando cronogramas…</p> : <>
      {selectorGrupo}
      {estadoContactos==='error'&&<p role="alert" className="text-xs text-danger">Historial no disponible: faltan permisos de Firebase. No se puede comprobar quién fue contactado; habilita las reglas antes de enviar recordatorios.</p>}
      <div className="rounded-2xl bg-brand p-4 text-white sm:p-5"><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold uppercase tracking-wide text-white/80">Saldo seleccionado</p><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 shrink-0 text-white/80"><path d="M3 6h18v14H3z M3 6l14-3v3 M21 12h-6v4h6"/></svg></div><p className="mt-2 break-words text-3xl font-extrabold tabular-nums tracking-tight sm:text-4xl">{soles(visibles.reduce((s,f)=>s+f.saldo,0))}</p><div className="mt-3 grid grid-cols-2 gap-3 border-t border-white/20 pt-3"><div><p className="text-xs text-white/80">Clientes</p><p className="text-xl font-extrabold tabular-nums">{visibles.length}</p></div><div className="border-l border-white/20 pl-3"><p className="text-xs text-white/80">Cuotas pendientes</p><p className="text-xl font-extrabold tabular-nums">{visibles.reduce((s,f)=>s+f.cuotas.length,0)}</p></div></div></div>
      {panelExportar}
      <h3 id="clientes-vencimientos" className="border-t border-line pt-4 text-base font-extrabold text-brand">CLIENTES <span className="text-xs font-medium text-ink-soft">· {visibles.length} resultados</span></h3>
      <div className="grid grid-cols-2 gap-2">{[['todos','Todos los contactos',pendientes.length],['enviados','Enviados',estadoContactos==='listo'?enviados.length:'—']].map(([id,label,n])=><button type="button" key={id} aria-pressed={filtroContacto===id} disabled={id==='enviados'&&estadoContactos!=='listo'} onClick={()=>{setFiltroContacto(id);setLimite(5);setExpandido(null)}} className={'min-w-0 rounded-xl border p-3 text-center transition active:scale-[0.98] disabled:opacity-50 '+(filtroContacto===id?'bg-brand text-white border-brand shadow-sm':'border-line bg-surface text-brand')}><span className="block text-2xl font-extrabold tabular-nums">{n}</span><span className="mt-1 block text-xs font-bold leading-tight">{label}</span></button>)}</div>
      <div className="grid gap-2"><select aria-label="Ordenar clientes" value={orden} onChange={e=>{setOrden(e.target.value);setLimite(5)}} className="w-full rounded-xl border border-line bg-paper p-2 text-sm"><option value="atraso">Ordenar por antigüedad</option><option value="saldo">Mayor saldo pendiente</option><option value="nombre">Nombre (A–Z)</option></select></div>
      <label className="block text-xs font-bold text-ink-soft">Buscar cliente<input type="search" value={busqueda} onChange={e=>{setBusqueda(e.target.value);setLimite(5);setExpandido(null)}} placeholder="Buscar por nombre, DNI o celular" className="mt-1 w-full rounded-xl border border-line bg-paper p-3 text-sm"/></label>
      {baseVista.length>baseAvisos.length&&<p className="text-xs text-ink-soft">Los próximos vencimientos aparecen para avisar un día antes.</p>}
      {!visibles.length&&<p className="rounded-xl bg-paper p-3 text-sm text-ink-soft">No hay clientes en esta categoría.</p>}
      <div className="divide-y divide-line">{visibles.slice(0,limite).map(f=><article key={f.id} className="py-2">
        <button type="button" aria-expanded={expandido===f.id} onClick={()=>setExpandido(expandido===f.id?null:f.id)} className="flex w-full items-center gap-2 py-2 text-left">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-paper font-bold text-brand">{f.nombre.charAt(0).toUpperCase()}</span>
          <span className="min-w-0 flex-1"><span className="block break-words text-sm font-bold text-ink">{f.nombre}</span><span className={'block text-xs '+(f.atraso>0?'text-danger':'text-ink-soft')}>{f.atraso>0?f.atraso+' días de atraso':f.atraso===0?'Vence hoy':'Vence en '+(-f.atraso)+' días'}</span><span className={'mt-1 block text-xs font-bold '+(enEspera(f)?'text-success':'text-ink-soft')}>{estadoFila(f)}</span></span>
          <span className="money shrink-0 text-xs font-bold">{soles(f.saldo)}</span><span className="text-ink-soft">{expandido===f.id?'⌃':'⌄'}</span>
        </button>
        {expandido===f.id&&<div className="mt-2 space-y-2 rounded-xl bg-paper p-3"><p className="text-xs text-ink-soft">{f.comisionista} · {f.cuotas.length} cuota(s)</p><p className="text-xs text-ink-soft">Fechas: {f.cuotas.slice().sort((a,b)=>a.fecha.localeCompare(b.fecha)).map(c=>fecha(c.fecha)).join(' · ')}</p><div className="grid grid-cols-2 gap-2"><Link to={'/clientes/'+f.id} className="rounded-lg border border-line bg-surface py-2 text-center text-xs font-bold text-brand">Ver ficha</Link><button type="button" onClick={()=>preparar(f)} className="rounded-lg bg-brand py-2 text-xs font-bold text-white">{contacto(f)?.ultimoEnvio?'Reenviar recordatorio':'Recordatorio'}</button></div>{contacto(f)?.ultimoEnvio&&<p className="text-xs text-ink-soft">Último envío confirmado: {fechaContacto(contacto(f).ultimoEnvio)} · {contacto(f).total} aviso(s)</p>}</div>}
      </article>)}</div>
      {visibles.length>5&&<button type="button" aria-expanded={limite===Infinity} onClick={()=>{if(limite===Infinity){setLimite(5);setExpandido(null);document.getElementById('clientes-vencimientos')?.scrollIntoView({block:'start'})}else setLimite(Infinity)}} className="w-full rounded-xl border border-line p-2 text-sm font-semibold text-brand">{limite===Infinity?'Mostrar menos ↑':'Ver todos ('+visibles.length+') ↓'}</button>}
    </>}
    {mensaje&&<div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 sm:items-center sm:p-4"><div role="dialog" aria-label="Recordatorio de cuota" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-paper p-4 space-y-3 sm:rounded-3xl">
      <div className="flex justify-between"><h3 className="font-bold">Recordatorio de cuota</h3><button type="button" onClick={()=>setMensaje(null)}>Cerrar ✕</button></div>
      {!actual||error ? <p className="text-sm text-danger">La cuota cambió o no se pudo verificar. Cierra y vuelve a consultar.</p> : <>
        <p className="text-sm font-semibold">{actual.nombre}</p><p className="text-xs text-ink-soft">Celular: {actual.telefono||'Sin celular registrado'}</p>
        {contacto(actual)?.ultimoEnvio&&<div className="rounded-xl bg-brand-soft p-3 text-xs text-brand"><p className="font-bold">{estadoFila(actual)}</p><p>Último envío confirmado: {fechaContacto(contacto(actual).ultimoEnvio)}</p><button type="button" onClick={()=>setHistorial(!historial)} className="mt-2 underline">{historial?'Ocultar historial':'Ver historial'}</button>{historial&&<ul className="mt-2 space-y-1">{(contacto(actual).historial||[]).map((h,i)=><li key={i}>{fechaContacto(h.fecha)} · {h.grupo==='general'?'Recordatorio general':h.grupo==='vencidos'?'Todos los vencidos':GRUPOS.find(g=>g.id===h.grupo)?.label}</li>)}</ul>}</div>}
        <textarea value={mensaje.texto} onChange={e=>setMensaje({...mensaje,texto:e.target.value})} rows={8} className="w-full rounded-xl border border-line bg-surface p-3 text-sm"/>
        <button type="button" onClick={()=>preparar(actual)} className="text-xs font-semibold text-brand underline">Regenerar con saldo actual</button>
        {numeroWhatsApp && mensaje.texto.trim() && estadoContactos==='listo' && !guardando && !abiertoWhatsapp ? <a href={'https://wa.me/'+numeroWhatsApp+'?text='+encodeURIComponent(mensaje.texto)} target="_blank" rel="noopener noreferrer" onClick={e=>{if((enEspera(actual)||enviadoEn(actual,hoy))&&!window.confirm(enEspera(actual)?'El próximo aviso corresponde al '+fecha(actual.proximoAviso)+'. ¿Deseas reenviar ahora?':'Ya registraste un aviso para este cliente hoy. ¿Deseas abrir WhatsApp nuevamente?')){e.preventDefault();return}setAbiertoWhatsapp({cuotas:actual.cuotas.map(claveCuota),saldo:actual.saldo});setAviso('Cuando regreses, confirma si realmente enviaste el mensaje.')}} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#198754] py-3 font-bold text-white">💬 {contacto(actual)?.ultimoEnvio?'Reenviar por WhatsApp':'Abrir WhatsApp'}</a> : <p className="rounded-lg border border-line p-2 text-xs text-ink-soft">{estadoContactos!=='listo'?'Historial no verificado; no se puede iniciar el envío.':abiertoWhatsapp?'Confirma el envío anterior antes de abrir otro.':guardando?'Registrando envío…':!numeroWhatsApp?'Registra un celular peruano válido para abrir WhatsApp.':'Escribe un mensaje para continuar.'}</p>}
        <button type="button" disabled={!mensaje.texto.trim()} onClick={async()=>{try{await navigator.clipboard.writeText(mensaje.texto);setAviso('Mensaje copiado. No se ha enviado.')}catch{setAviso('No se pudo copiar. Selecciona el texto manualmente.')}}} className="w-full rounded-xl bg-brand py-3 font-bold text-white disabled:opacity-50">Copiar mensaje</button>
        {abiertoWhatsapp&&<div className="rounded-xl border border-brand/30 bg-brand-soft p-3 space-y-2"><p className="text-sm font-bold text-brand">¿Enviaste el mensaje en WhatsApp?</p><button type="button" disabled={guardando||estadoContactos!=='listo'} onClick={registrarEnvio} className="w-full rounded-xl bg-brand py-3 text-sm font-bold text-white disabled:opacity-50">{guardando?'Registrando…':'✓ Sí, confirmar envío'}</button><button type="button" disabled={guardando} onClick={()=>{setAbiertoWhatsapp(false);setAviso('No se registró ningún envío.')}} className="w-full rounded-xl border border-line py-2 text-sm">No lo envié</button>{estadoContactos!=='listo'&&<p className="text-xs text-danger">No se puede guardar hasta habilitar el historial en Firebase.</p>}</div>}
        <p className="text-xs text-ink-soft">Revisa el saldo antes de contactar. Usa únicamente un canal autorizado, con consentimiento y en horarios permitidos. WhatsApp se abre con el mensaje preparado; debes confirmar el envío manualmente. Su uso está sujeto a las políticas de WhatsApp sobre cobranzas.</p>
        {aviso&&<p role="status" className="text-xs text-brand">{aviso}</p>}
      </>}
    </div></div>}
  </section>
}
