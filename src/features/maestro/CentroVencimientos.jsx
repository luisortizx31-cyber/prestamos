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
export default function CentroVencimientos({maestroId, resumen=false, onAbrir, soloCartera=false, soloExportar=false, soloRecordatorios=false}) {
  const [fuentes,setFuentes]=useState({})
  const [errores,setErrores]=useState({})
  const [intento,setIntento]=useState(0)
  const [hoy,setHoy]=useState(()=>dia(new Date()))
  const [filtro,setFiltro]=useState(()=>soloCartera||soloExportar||soloRecordatorios?'':new URLSearchParams(window.location.search).get('comisionista')||'')
  const [vista,setVista]=useState(soloRecordatorios?'vencidos':'general')
  const [categoriaExportar,setCategoriaExportar]=useState('vencidos')
  const [contactoExportar,setContactoExportar]=useState('todos')
  const [fechaHistorial,setFechaHistorial]=useState(()=>dia(new Date()))
  const [busqueda,setBusqueda]=useState('')
  const [orden,setOrden]=useState('atraso')
  const [expandido,setExpandido]=useState(null)
  const [limite,setLimite]=useState(15)
  const [mensaje,setMensaje]=useState(null)
  const [aviso,setAviso]=useState('')
  const [contactos,setContactos]=useState({})
  const [estadoContactos,setEstadoContactos]=useState('cargando')
  const [filtroContacto,setFiltroContacto]=useState('pendientes')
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
  const cubiertas=f=>f.cuotas.every(c=>(contacto(f)?.cuotas||[]).includes(c.prestamo+'/'+c.id+'/'+c.fecha))
  const contactadoHoy=f=>dia(contacto(f)?.ultimoEnvio)===hoy && cubiertas(f)
  const enviadoEn=(f,fecha)=> (contacto(f)?.historial||[]).some(h=>dia(h.fecha)===fecha)||dia(contacto(f)?.ultimoEnvio)===fecha
  const estadoFila=f=>estadoContactos!=='listo'?'Sin verificar':contactadoHoy(f)?'Enviado hoy':contacto(f)?.ultimoEnvio?'Contactado antes':'Pendiente'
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
        tx.set(referencia,{ultimoEnvio:serverTimestamp(),total:(anterior.total||0)+1,cuotas:dia(anterior.ultimoEnvio)===fechaEnvio?[...new Set([...(anterior.cuotas||[]),...cuotas])]:cuotas,historial:[evento,...(anterior.historial||[])].slice(0,30)})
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
  const coincide=f=>!termino||[f.nombre,f.dni,f.telefono,f.comisionista].some(v=>normalizar(v).includes(termino))
  const pendientes=baseVista.filter(f=>!contactadoHoy(f))
  const enviados=baseVista.filter(f=>enviadoEn(f,fechaHistorial))
  const visibles=(filtroContacto==='enviados'?enviados:filtroContacto==='pendientes'&&estadoContactos==='listo'?pendientes:baseVista).filter(coincide).sort((a,b)=>orden==='saldo'?b.saldo-a.saldo:orden==='nombre'?a.nombre.localeCompare(b.nombre,'es'):b.atraso-a.atraso)
  const historialFecha=Object.entries(contactos).flatMap(([id,c])=>(c.historial||[]).filter(h=>dia(h.fecha)===fechaHistorial).map(h=>({id,...h}))).filter(h=>!filtro||fuentes.clientes?.some(c=>c.id===h.id&&c.comisionistaId===filtro)).filter(h=>!termino||normalizar(h.nombre||fuentes.clientes?.find(c=>c.id===h.id)?.nombre).includes(termino)).sort((a,b)=>(b.fecha?.toMillis?.()||0)-(a.fecha?.toMillis?.()||0))
  const opcionesExportar=[{id:'vencidos',label:'Todos los deudores vencidos'},{id:'general',label:'Lista general de recordatorios'},...GRUPOS]
  const baseExportar=categoriaExportar==='vencidos'?[...deudoresAgrupados.values()]:categoriaExportar==='general'?general:filas.filter(f=>f.g===categoriaExportar)
  const registrosExportar=baseExportar.filter(f=>contactoExportar==='todos'||!contactadoHoy(f)).sort((a,b)=>orden==='saldo'?b.saldo-a.saldo:orden==='nombre'?a.nombre.localeCompare(b.nombre,'es'):b.atraso-a.atraso)
  const tituloExportar=opcionesExportar.find(o=>o.id===categoriaExportar)?.label+(contactoExportar==='pendientes'?' · Sin aviso completo hoy':'')
  const datosExportar=registrosExportar.map(f=>({nombre:f.nombre,asesor:f.comisionista,detalle:f.cuotas.slice().sort((a,b)=>a.fecha.localeCompare(b.fecha)).map(c=>fecha(c.fecha)+' · '+soles(c.saldo)).join(' / '),saldo:Math.round(f.saldo*100)/100,estado:estadoFila(f)+' · '+(f.atraso>0?f.atraso+' días de atraso':f.atraso===0?'Vence hoy':'Vence en '+(-f.atraso)+' días')}))
  const cantidadVencidos=new Set(vencidos.map(f=>f.id)).size
  const saldoVencido=vencidos.reduce((s,f)=>s+f.saldo,0)
  const cantidadHoy=new Set(filas.filter(f=>f.g==='hoy').map(f=>f.id)).size
  const cantidadProximos=new Set(filas.filter(f=>f.g==='proximas').map(f=>f.id)).size
  function preparar(f){
    const detalle=f.cuotas.slice().sort((a,b)=>a.fecha.localeCompare(b.fecha)).map(c=>fecha(c.fecha)+' · '+soles(c.saldo)+' · '+(c.atraso>0?c.atraso+' días de atraso':c.atraso===0?'vence hoy':'vence en '+(-c.atraso)+' días')).join('\n')
    setMensaje({id:f.id,g:f.g,texto:'Hola, '+f.nombre+'. Le compartimos el recordatorio de sus cuotas pendientes:\n'+detalle+'\nImporte pendiente de estas cuotas: '+soles(f.saldo)+'. Si ya realizó algún pago, comuníquese con su asesor para verificarlo. Gracias.'})
    setAviso('');setAbiertoWhatsapp(false);setHistorial(false)
  }
  const actual=mensaje&&(mensaje.g==='general'?general:mensaje.g==='vencidos'?[...deudoresAgrupados.values()]:filas).find(f=>f.id===mensaje.id&&f.g===mensaje.g)
  const celular = String(actual?.telefono ?? '').replace(/\D/g,'')
  const numeroWhatsApp = /^9\d{8}$/.test(celular) ? '51'+celular : /^519\d{8}$/.test(celular) ? celular : null
  const panelExportar=(<section className="rounded-xl border border-line bg-paper p-3 space-y-3">
        <div><h3 className="text-sm font-bold text-brand">Exportar cartera</h3><p className="text-xs text-ink-soft">Elige qué exportar sin cambiar la lista que estás consultando. Se respeta el comisionista seleccionado arriba, no la búsqueda de clientes.</p></div>
        <label className="block text-xs font-bold text-ink-soft">Tipo de reporte<select value={categoriaExportar} onChange={e=>setCategoriaExportar(e.target.value)} className="mt-1 block w-full rounded-lg border border-line bg-surface p-3 text-sm text-ink">{opcionesExportar.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
        <label className="block text-xs font-bold text-ink-soft">Estado de contacto<select value={contactoExportar} onChange={e=>setContactoExportar(e.target.value)} className="mt-1 block w-full rounded-lg border border-line bg-surface p-3 text-sm text-ink"><option value="todos">Todos (incluye contactados)</option><option value="pendientes" disabled={estadoContactos!=='listo'}>Sin aviso completo hoy</option></select></label>
        <div className="rounded-lg border border-line bg-surface p-3"><p className="text-xs text-ink-soft">{registrosExportar.length} clientes únicos · {registrosExportar.reduce((s,f)=>s+f.cuotas.length,0)} cuotas</p><p className="money text-xl font-extrabold text-brand">{soles(registrosExportar.reduce((s,f)=>s+f.saldo,0))}</p><p className="text-xs text-ink-soft">Importe de las cuotas seleccionadas</p></div>
        {contactoExportar==='pendientes'&&estadoContactos!=='listo'?<p role="alert" className="text-xs text-danger">No se puede verificar el historial. Selecciona Todos para exportar.</p>:<ExportarRecordatorios key={JSON.stringify([categoriaExportar,contactoExportar,filtro,hoy,datosExportar])} titulo={tituloExportar} fecha={fecha(hoy)} filas={datosExportar} historial={false}/>}
      </section>)
  if(soloExportar)return <div className="space-y-3">
    {!soloCartera&&<label className="block text-xs font-semibold text-ink-soft">Comisionista<select value={filtro} onChange={e=>setFiltro(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-paper p-3 text-sm"><option value="">Todos los comisionistas</option><option value={maestroId}>Mi cartera (Maestro)</option>{(fuentes.usuarios||[]).map(u=><option key={u.id} value={u.id}>{u.nombre||'Sin nombre'}</option>)}</select></label>}
    {error?<p role="alert" className="text-sm text-danger">No se pudo verificar la cartera. <button type="button" className="underline" onClick={()=>{setFuentes({});setErrores({});setIntento(n=>n+1)}}>Reintentar</button></p>:!listo?<p role="status" className="text-sm text-ink-soft">Consultando deudores…</p>:panelExportar}
  </div>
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
    <div className="flex items-center justify-between gap-2"><div><h2 className="font-extrabold text-ink">{soloRecordatorios?"Recordatorios de pago":"Centro de vencimientos"}</h2><p className="text-xs text-ink-soft">{soloCartera?'Mi cartera':'Cartera general'} · {fecha(hoy)}</p></div><span className="text-2xl">📅</span></div>
    {!soloCartera&&<label className="block text-xs font-semibold text-ink-soft">Comisionista<select value={filtro} onChange={e=>{setFiltro(e.target.value);setLimite(15);setMensaje(null)}} className="mt-1 w-full rounded-xl border border-line bg-paper p-2.5 text-sm text-ink"><option value="">Todos los comisionistas</option><option value={maestroId}>Mi cartera (Maestro)</option>{(fuentes.usuarios||[]).map(u=><option key={u.id} value={u.id}>{u.nombre||'Sin nombre'}</option>)}</select></label>}
    {error ? <div role="alert" className="rounded-xl bg-danger-soft p-3 text-sm text-danger">No se pudo verificar toda la cartera. <button type="button" className="underline" onClick={()=>{setFuentes({});setErrores({});setIntento(n=>n+1)}}>Reintentar</button></div> : !listo ? <p className="text-sm text-ink-soft">Consultando cronogramas…</p> : <>
      <div className="rounded-xl bg-brand p-4 text-white"><p className="text-xs uppercase tracking-wide text-white/80">Saldo vencido</p><p className="money text-2xl font-extrabold">{soles(saldoVencido)}</p><p className="text-xs">{cantidadVencidos} clientes únicos con atraso · {vencidos.reduce((s,f)=>s+f.cuotas.length,0)} cuotas vencidas</p></div>
      {soloRecordatorios?<label className="block text-xs font-bold text-ink-soft">Elegir grupo de clientes<select value={vista} onChange={e=>{setVista(e.target.value);setLimite(15);setExpandido(null);setMensaje(null)}} className="mt-1 w-full rounded-xl border border-line bg-paper p-3 text-sm">{opcionesExportar.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>:<>      <section className="rounded-xl border border-line bg-surface p-3 space-y-3">
        <h3 className="text-sm font-bold text-brand">Resumen de recordatorios</h3>
        <div className="grid grid-cols-2 gap-2">
          {[[general.length,'Clientes únicos'],[totalCuotasRecordatorio,'Cuotas pendientes'],[clientesEnVariasCategorias,'Clientes en varias categorías'],[aparicionesCategorias,'Apariciones en categorías']].map(([n,label])=><div key={label} className="rounded-lg border border-line bg-paper p-3"><p className="money text-xl font-extrabold text-brand">{n}</p><p className="text-xs text-ink-soft">{label}</p></div>)}
        </div>
        {clientesEnVariasCategorias>0&&<p className="text-xs text-ink-soft">Hay {clientesEnVariasCategorias} cliente(s) con cuotas en diferentes categorías. Por eso las apariciones ({aparicionesCategorias}) pueden superar el número de clientes únicos ({general.length}). Cada cuota se cuenta una sola vez.</p>}
      </section>
      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
        <button type="button" aria-pressed={vista==='general'} onClick={()=>{setVista('general');setLimite(15);setMensaje(null);setExpandido(null)}} className={'flex w-full items-center justify-between gap-3 p-3 text-left '+(vista==='general'?'bg-brand-soft':'bg-surface')}>
          <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-brand">Lista general de recordatorios</span><span className="block text-xs text-ink-soft">Sin duplicar clientes</span></span>
          <span className="text-right"><span className="block text-sm font-bold">{general.length} clientes únicos</span><span className="block text-xs text-ink-soft">{totalCuotasRecordatorio} cuotas</span><span className="money text-xs font-semibold">{soles(general.reduce((s,f)=>s+f.saldo,0))}</span></span><span>›</span>
        </button>
        {GRUPOS.map(g=>{const items=filas.filter(f=>f.g===g.id);const cuotas=items.reduce((s,f)=>s+f.cuotas.length,0);return <button type="button" key={g.id} aria-pressed={vista===g.id} onClick={()=>{setVista(g.id);setLimite(15);setMensaje(null);setExpandido(null)}} className={'flex w-full items-center gap-2 px-3 py-3 text-left '+(vista===g.id?'bg-brand-soft':'bg-surface')}><span className={'h-3 w-3 shrink-0 rounded-full '+g.tono.split(' ')[0]}/><span className="min-w-0 flex-1 text-sm font-semibold text-ink">{g.label}</span><span className="text-right"><span className="block text-sm font-bold text-ink">{items.length} clientes</span><span className="block text-xs text-ink-soft">{cuotas} cuotas</span><span className="money block text-xs font-semibold text-ink">{soles(items.reduce((s,f)=>s+f.saldo,0))}</span></span><span className="text-ink-soft">›</span></button>})}
      </div>
      <p className="text-xs text-ink-soft">La lista general agrupa las cuotas vencidas, de hoy y de los próximos 3 días en un recordatorio por cliente. Los conteos por categoría corresponden a clientes con cuotas en ese tramo, según la cartera seleccionada, antes de filtrar por búsqueda o estado de envío.</p>
      </>}
      <div className="grid gap-2"><input type="search" value={busqueda} onChange={e=>{setBusqueda(e.target.value);setLimite(15);setExpandido(null)}} placeholder="Buscar por nombre, DNI o celular" className="w-full rounded-xl border border-line bg-paper p-3 text-sm"/><select aria-label="Ordenar clientes" value={orden} onChange={e=>{setOrden(e.target.value);setLimite(15)}} className="w-full rounded-xl border border-line bg-paper p-2 text-sm"><option value="atraso">Ordenar por antigüedad</option><option value="saldo">Mayor saldo pendiente</option><option value="nombre">Nombre (A–Z)</option></select></div>
      {estadoContactos==='error'&&<p role="alert" className="text-xs text-danger">Historial no disponible: faltan permisos de Firebase. No se puede comprobar quién fue contactado; habilita las reglas antes de enviar recordatorios.</p>}
      <div className="flex flex-wrap gap-2">{[['todos','Todos'],['pendientes','Pendientes ('+(estadoContactos==='listo'?pendientes.length:'—')+')'],['enviados','Enviados por fecha']].map(([id,label])=><button key={id} disabled={id!=='todos'&&estadoContactos!=='listo'} onClick={()=>{setFiltroContacto(id);setLimite(15);setExpandido(null)}} className={'rounded-lg border px-3 py-2 text-xs font-bold '+(filtroContacto===id?'bg-brand text-white border-brand':'border-line bg-surface text-ink')}>{label}</button>)}</div>
      {filtroContacto==='enviados'&&<div className="rounded-xl border border-line bg-paper p-3 space-y-2"><label className="block text-xs font-semibold">Fecha de envío<input type="date" value={fechaHistorial} max={hoy} onChange={e=>{if(e.target.value){setFechaHistorial(e.target.value);setLimite(15)}}} className="mt-1 block w-full rounded-lg border border-line bg-surface p-2"/></label><p className="text-xs text-ink-soft">{new Set(historialFecha.map(h=>h.id)).size} clientes · {historialFecha.length} envíos confirmados registrados</p><div className="max-h-60 overflow-y-auto divide-y divide-line">{historialFecha.map((h,i)=><div key={h.id+'-'+i} className="py-2 text-xs"><p className="font-bold">{h.nombre||fuentes.clientes?.find(c=>c.id===h.id)?.nombre||'Cliente'}</p><p className="text-ink-soft">{fechaContacto(h.fecha)}{h.saldo!=null?' · '+soles(h.saldo):''}</p>{!general.some(f=>f.id===h.id)&&<p className="text-ink-soft">Sin cuotas exigibles en la lista actual</p>}</div>)}</div></div>}
      {!soloRecordatorios&&panelExportar}
      {!soloRecordatorios&&filtroContacto==='enviados'&&
<ExportarRecordatorios key={JSON.stringify([vista,filtro,busqueda,orden,filtroContacto,fechaHistorial,estadoContactos,visibles.map(f=>[f.id,f.saldo,f.atraso,f.cuotas.map(c=>[c.fecha,c.saldo]),estadoFila(f)]),historialFecha.map(h=>[h.id,h.saldo,fechaContacto(h.fecha)])])} titulo={filtroContacto==='enviados'?'Envíos confirmados del '+fecha(fechaHistorial):vista==='general'?'Lista general de recordatorios':GRUPOS.find(g=>g.id===vista)?.label} fecha={fecha(hoy)} filas={filtroContacto==='enviados'?historialFecha.filter(h=>vista==='general'||h.grupo===vista).map(h=>({nombre:h.nombre||'Cliente',asesor:h.comisionista||'',detalle:fechaContacto(h.fecha),saldo:h.saldo??null,estado:'Envío confirmado'})):visibles.map(f=>({nombre:f.nombre,asesor:f.comisionista,detalle:f.cuotas.slice().sort((a,b)=>a.fecha.localeCompare(b.fecha)).map(c=>fecha(c.fecha)+' · '+soles(c.saldo)).join(' / '),saldo:f.saldo,estado:estadoFila(f)+' · '+(f.atraso>0?f.atraso+' días de atraso':f.atraso===0?'Vence hoy':'Vence en '+(-f.atraso)+' días')}))} historial={filtroContacto==='enviados'} />}

      <h3 className="border-t border-line pt-3 text-sm font-bold">{vista==='general'?'Lista general':vista==='vencidos'?'Todos los deudores vencidos':GRUPOS.find(g=>g.id===vista)?.label} · {visibles.length} clientes</h3>
      {!visibles.length&&<p className="rounded-xl bg-paper p-3 text-sm text-ink-soft">No hay clientes en esta categoría.</p>}
      <div className="divide-y divide-line">{visibles.slice(0,limite).map(f=><article key={f.id} className="py-2">
        <button type="button" aria-expanded={expandido===f.id} onClick={()=>setExpandido(expandido===f.id?null:f.id)} className="flex w-full items-center gap-2 py-2 text-left">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-paper font-bold text-brand">{f.nombre.charAt(0).toUpperCase()}</span>
          <span className="min-w-0 flex-1"><span className="block break-words text-sm font-bold text-ink">{f.nombre}</span><span className={'block text-xs '+(f.atraso>0?'text-danger':'text-ink-soft')}>{f.atraso>0?f.atraso+' días de atraso':f.atraso===0?'Vence hoy':'Vence en '+(-f.atraso)+' días'}</span><span className={'mt-1 block text-xs font-bold '+(contactadoHoy(f)?'text-success':'text-ink-soft')}>{estadoFila(f)}</span></span>
          <span className="money shrink-0 text-xs font-bold">{soles(f.saldo)}</span><span className="text-ink-soft">{expandido===f.id?'⌃':'⌄'}</span>
        </button>
        {expandido===f.id&&<div className="mt-2 space-y-2 rounded-xl bg-paper p-3"><p className="text-xs text-ink-soft">{f.comisionista} · {f.cuotas.length} cuota(s)</p><p className="text-xs text-ink-soft">Fechas: {f.cuotas.slice().sort((a,b)=>a.fecha.localeCompare(b.fecha)).map(c=>fecha(c.fecha)).join(' · ')}</p><div className="grid grid-cols-2 gap-2"><Link to={'/clientes/'+f.id} className="rounded-lg border border-line bg-surface py-2 text-center text-xs font-bold text-brand">Ver ficha</Link><button type="button" onClick={()=>preparar(f)} className="rounded-lg bg-brand py-2 text-xs font-bold text-white">{contacto(f)?.ultimoEnvio?'Reenviar recordatorio':'Recordatorio'}</button></div>{contacto(f)?.ultimoEnvio&&<p className="text-xs text-ink-soft">Último envío confirmado: {fechaContacto(contacto(f).ultimoEnvio)} · {contacto(f).total} aviso(s)</p>}</div>}
      </article>)}</div>
      {visibles.length>limite&&<button type="button" onClick={()=>setLimite(n=>n+15)} className="w-full rounded-xl border border-line p-2 text-sm">Ver más clientes</button>}
    </>}
    {mensaje&&<div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 sm:items-center sm:p-4"><div role="dialog" aria-label="Recordatorio de cuota" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-paper p-4 space-y-3 sm:rounded-3xl">
      <div className="flex justify-between"><h3 className="font-bold">Recordatorio de cuota</h3><button type="button" onClick={()=>setMensaje(null)}>Cerrar ✕</button></div>
      {!actual||error ? <p className="text-sm text-danger">La cuota cambió o no se pudo verificar. Cierra y vuelve a consultar.</p> : <>
        <p className="text-sm font-semibold">{actual.nombre}</p><p className="text-xs text-ink-soft">Celular: {actual.telefono||'Sin celular registrado'}</p>
        {contacto(actual)?.ultimoEnvio&&<div className="rounded-xl bg-brand-soft p-3 text-xs text-brand"><p className="font-bold">{estadoFila(actual)}</p><p>Último envío confirmado: {fechaContacto(contacto(actual).ultimoEnvio)}</p><button type="button" onClick={()=>setHistorial(!historial)} className="mt-2 underline">{historial?'Ocultar historial':'Ver historial'}</button>{historial&&<ul className="mt-2 space-y-1">{(contacto(actual).historial||[]).map((h,i)=><li key={i}>{fechaContacto(h.fecha)} · {h.grupo==='general'?'Recordatorio general':h.grupo==='vencidos'?'Todos los vencidos':GRUPOS.find(g=>g.id===h.grupo)?.label}</li>)}</ul>}</div>}
        <textarea value={mensaje.texto} onChange={e=>setMensaje({...mensaje,texto:e.target.value})} rows={8} className="w-full rounded-xl border border-line bg-surface p-3 text-sm"/>
        <button type="button" onClick={()=>preparar(actual)} className="text-xs font-semibold text-brand underline">Regenerar con saldo actual</button>
        {numeroWhatsApp && mensaje.texto.trim() && estadoContactos==='listo' && !guardando && !abiertoWhatsapp ? <a href={'https://wa.me/'+numeroWhatsApp+'?text='+encodeURIComponent(mensaje.texto)} target="_blank" rel="noopener noreferrer" onClick={e=>{if(enviadoEn(actual,hoy)&&!window.confirm('Ya registraste un aviso para este cliente hoy. ¿Deseas abrir WhatsApp nuevamente?')){e.preventDefault();return}setAbiertoWhatsapp({cuotas:actual.cuotas.map(c=>c.prestamo+'/'+c.id+'/'+c.fecha),saldo:actual.saldo});setAviso('Cuando regreses, confirma si realmente enviaste el mensaje.')}} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#198754] py-3 font-bold text-white">💬 {contacto(actual)?.ultimoEnvio?'Reenviar por WhatsApp':'Abrir WhatsApp'}</a> : <p className="rounded-lg border border-line p-2 text-xs text-ink-soft">{estadoContactos!=='listo'?'Historial no verificado; no se puede iniciar el envío.':abiertoWhatsapp?'Confirma el envío anterior antes de abrir otro.':guardando?'Registrando envío…':!numeroWhatsApp?'Registra un celular peruano válido para abrir WhatsApp.':'Escribe un mensaje para continuar.'}</p>}
        <button type="button" disabled={!mensaje.texto.trim()} onClick={async()=>{try{await navigator.clipboard.writeText(mensaje.texto);setAviso('Mensaje copiado. No se ha enviado.')}catch{setAviso('No se pudo copiar. Selecciona el texto manualmente.')}}} className="w-full rounded-xl bg-brand py-3 font-bold text-white disabled:opacity-50">Copiar mensaje</button>
        {abiertoWhatsapp&&<div className="rounded-xl border border-brand/30 bg-brand-soft p-3 space-y-2"><p className="text-sm font-bold text-brand">¿Enviaste el mensaje en WhatsApp?</p><button type="button" disabled={guardando||estadoContactos!=='listo'} onClick={registrarEnvio} className="w-full rounded-xl bg-brand py-3 text-sm font-bold text-white disabled:opacity-50">{guardando?'Registrando…':'✓ Sí, confirmar envío'}</button><button type="button" disabled={guardando} onClick={()=>{setAbiertoWhatsapp(false);setAviso('No se registró ningún envío.')}} className="w-full rounded-xl border border-line py-2 text-sm">No lo envié</button>{estadoContactos!=='listo'&&<p className="text-xs text-danger">No se puede guardar hasta habilitar el historial en Firebase.</p>}</div>}
        <p className="text-xs text-ink-soft">Revisa el saldo antes de contactar. Usa únicamente un canal autorizado, con consentimiento y en horarios permitidos. WhatsApp se abre con el mensaje preparado; debes confirmar el envío manualmente. Su uso está sujeto a las políticas de WhatsApp sobre cobranzas.</p>
        {aviso&&<p role="status" className="text-xs text-brand">{aviso}</p>}
      </>}
    </div></div>}
  </section>
}
