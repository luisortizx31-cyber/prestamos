import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { collection, collectionGroup, query, where, onSnapshot } from 'firebase/firestore'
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
export default function CentroVencimientos({maestroId}) {
  const [fuentes,setFuentes]=useState({})
  const [errores,setErrores]=useState({})
  const [intento,setIntento]=useState(0)
  const [hoy,setHoy]=useState(()=>dia(new Date()))
  const [filtro,setFiltro]=useState('')
  const [vista,setVista]=useState('hoy')
  const [limite,setLimite]=useState(15)
  const [mensaje,setMensaje]=useState(null)
  const [aviso,setAviso]=useState('')
  useEffect(()=>{
    const t=setInterval(()=>setHoy(dia(new Date())),30000)
    return ()=>clearInterval(t)
  },[])
  useEffect(()=>{
    if(!maestroId)return
    const fuentesConsulta={
      clientes:collection(db,'clientes'),
      usuarios:query(collection(db,'usuarios'),where('role','==','collector')),
      prestamos:collection(db,'prestamos'),
      cuotas:query(collectionGroup(db,'cuotas'),where('estado','==',ESTADO_CUOTA.PENDIENTE))
    }
    let activo=true
    const cancelaciones=Object.entries(fuentesConsulta).map(([k,q])=>onSnapshot(q,snap=>{
      if(!activo)return
      setFuentes(prev=>({...prev,[k]:snap.docs.map(d=>({ ...d.data(),id:d.id,prestamoPadre:k==='cuotas'?d.ref.parent.parent?.id:null}))}))
      setErrores(prev=>({...prev,[k]:false}))
    },()=>{if(activo)setErrores(prev=>({...prev,[k]:true}))}))
    return ()=>{activo=false;cancelaciones.forEach(fn=>fn())}
  },[maestroId,intento])
  const listo=['clientes','usuarios','prestamos','cuotas'].every(k=>Array.isArray(fuentes[k]))
  const error=Object.values(errores).some(Boolean)
  const filas=useMemo(()=>{
    if(!listo)return []
    const clientes=new Map(fuentes.clientes.map(c=>[c.id,c]))
    const prestamos=new Map(fuentes.prestamos.filter(p=>solicitudEstaAprobada(p)&&!p.renovado&&!(p.totalCuotas>0&&p.cuotasPagadas>=p.totalCuotas)).map(p=>[p.id,p]))
    const usuarios=new Map(fuentes.usuarios.map(u=>[u.id,u.nombre]))
    const mapa=new Map()
    for(const c of fuentes.cuotas){
      const p=prestamos.get(c.prestamoPadre),cl=p&&clientes.get(p.clienteId)
      if(!cl || (filtro&&cl.comisionistaId!==filtro) || c.recalendarizacionPendiente)continue
      const f=dia(c.fechaVencimiento)
      if(!f)continue
      const atraso=diasEntre(hoy,f),g=grupo(atraso)
      const saldo=Math.round((Number(c.monto||0)-Number(c.montoPagado||0))*100)/100
      if(!g||!Number.isFinite(saldo)||saldo<=0)continue
      const key=cl.id+'|'+g
      if(!mapa.has(key))mapa.set(key,{id:cl.id,g,nombre:cl.nombre||'Sin nombre',telefono:cl.telefono,comisionista:cl.comisionistaId===maestroId?'Mi cartera (Maestro)':usuarios.get(cl.comisionistaId)||'Sin identificar',cuotas:[],saldo:0,atraso})
      const item=mapa.get(key)
      item.cuotas.push({fecha:f,saldo,atraso,id:c.id,prestamo:p.id})
      item.saldo+=saldo
      item.atraso=Math.max(item.atraso,atraso)
    }
    return [...mapa.values()].sort((a,b)=>b.atraso-a.atraso||a.nombre.localeCompare(b.nombre,'es'))
  },[fuentes,listo,hoy,filtro,maestroId])
  const visibles=filas.filter(f=>f.g===vista)
  function preparar(f){
    const periodo=f.atraso>0?'presenta '+f.atraso+' día(s) de atraso en su cuota más antigua':f.atraso===0?'tiene cuota(s) con vencimiento hoy':'tiene cuota(s) próximas a vencer'
    const detalle=f.cuotas.slice().sort((a,b)=>a.fecha.localeCompare(b.fecha)).map(c=>fecha(c.fecha)+': '+soles(c.saldo)).join('\n')
    setMensaje({id:f.id,g:f.g,texto:'Hola, '+f.nombre+'. Le informamos que '+periodo+'.\n'+detalle+'\nSaldo de estas cuotas: '+soles(f.saldo)+'. Si ya realizó un pago, por favor contacte a su asesor para verificarlo. Gracias.'})
    setAviso('')
  }
  const actual=mensaje&&filas.find(f=>f.id===mensaje.id&&f.g===mensaje.g)
  return <section className="mb-6 rounded-2xl border border-line bg-surface p-4 shadow-sm space-y-3">
    <div className="flex items-center justify-between gap-2"><div><h2 className="font-extrabold text-ink">Centro de vencimientos</h2><p className="text-xs text-ink-soft">Cartera general · {fecha(hoy)}</p></div><span className="text-2xl">📅</span></div>
    <label className="block text-xs font-semibold text-ink-soft">Comisionista<select value={filtro} onChange={e=>{setFiltro(e.target.value);setLimite(15);setMensaje(null)}} className="mt-1 w-full rounded-xl border border-line bg-paper p-2.5 text-sm text-ink"><option value="">Todos los comisionistas</option><option value={maestroId}>Mi cartera (Maestro)</option>{(fuentes.usuarios||[]).map(u=><option key={u.id} value={u.id}>{u.nombre||'Sin nombre'}</option>)}</select></label>
    {error ? <div role="alert" className="rounded-xl bg-danger-soft p-3 text-sm text-danger">No se pudo verificar toda la cartera. <button type="button" className="underline" onClick={()=>{setFuentes({});setErrores({});setIntento(n=>n+1)}}>Reintentar</button></div> : !listo ? <p className="text-sm text-ink-soft">Consultando cronogramas…</p> : <>
      <div className="grid grid-cols-2 gap-2">{GRUPOS.map(g=>{const items=filas.filter(f=>f.g===g.id);return <button type="button" key={g.id} aria-pressed={vista===g.id} onClick={()=>{setVista(g.id);setLimite(15);setMensaje(null)}} className={'rounded-xl p-3 text-left '+g.tono+' '+(vista===g.id?'ring-2 ring-brand ring-offset-2':'')}><p className="text-xs font-bold">{g.label}</p><p className="mt-1 text-xl font-extrabold">{items.length} <span className="text-xs">clientes</span></p><p className="money text-xs font-semibold">{soles(items.reduce((s,f)=>s+f.saldo,0))}</p></button>})}</div>
      <p className="text-xs text-ink-soft">Los clientes pueden aparecer en más de un grupo si tienen varias cuotas. Se muestra el saldo pendiente de cada grupo, descontando abonos registrados.</p>
      <h3 className="border-t border-line pt-3 text-sm font-bold">{GRUPOS.find(g=>g.id===vista)?.label} · {visibles.length} clientes</h3>
      {!visibles.length&&<p className="rounded-xl bg-paper p-3 text-sm text-ink-soft">No hay clientes en esta categoría.</p>}
      <div className="divide-y divide-line">{visibles.slice(0,limite).map(f=><article key={f.id} className="space-y-2 py-3">
        <div className="flex justify-between gap-3"><Link to={'/clientes/'+f.id} className="min-w-0 font-bold text-brand break-words">{f.nombre} ›</Link><span className="money shrink-0 font-bold text-ink">{soles(f.saldo)}</span></div>
        <p className="text-xs text-ink-soft">{f.comisionista} · {f.cuotas.length} cuota(s)</p><p className={'text-xs font-semibold '+(f.atraso>0?'text-danger':'text-ink-soft')}>{f.atraso>0?f.atraso+' días de atraso máximo':f.atraso===0?'Vence hoy':'Vence en '+(-f.atraso)+' días'}</p>
        <p className="text-xs text-ink-soft">Fechas: {f.cuotas.slice().sort((a,b)=>a.fecha.localeCompare(b.fecha)).map(c=>fecha(c.fecha)).join(' · ')}</p>
        <button type="button" onClick={()=>preparar(f)} className="w-full rounded-lg border border-brand/30 bg-brand-soft py-2 text-xs font-bold text-brand">Preparar recordatorio</button>
      </article>)}</div>
      {visibles.length>limite&&<button type="button" onClick={()=>setLimite(n=>n+15)} className="w-full rounded-xl border border-line p-2 text-sm">Ver más clientes</button>}
    </>}
    {mensaje&&<div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 sm:items-center sm:p-4"><div role="dialog" aria-label="Recordatorio de cuota" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-paper p-4 space-y-3 sm:rounded-3xl">
      <div className="flex justify-between"><h3 className="font-bold">Recordatorio de cuota</h3><button type="button" onClick={()=>setMensaje(null)}>Cerrar ✕</button></div>
      {!actual||error ? <p className="text-sm text-danger">La cuota cambió o no se pudo verificar. Cierra y vuelve a consultar.</p> : <>
        <p className="text-sm font-semibold">{actual.nombre}</p><p className="text-xs text-ink-soft">Celular: {actual.telefono||'Sin celular registrado'}</p>
        <textarea value={mensaje.texto} onChange={e=>setMensaje({...mensaje,texto:e.target.value})} rows={8} className="w-full rounded-xl border border-line bg-surface p-3 text-sm"/>
        <button type="button" onClick={()=>preparar(actual)} className="text-xs font-semibold text-brand underline">Regenerar con saldo actual</button>
        <button type="button" disabled={!mensaje.texto.trim()} onClick={async()=>{try{await navigator.clipboard.writeText(mensaje.texto);setAviso('Mensaje copiado. No se ha enviado.')}catch{setAviso('No se pudo copiar. Selecciona el texto manualmente.')}}} className="w-full rounded-xl bg-brand py-3 font-bold text-white disabled:opacity-50">Copiar mensaje</button>
        <p className="text-xs text-ink-soft">Revisa el saldo antes de contactar. Usa únicamente un canal autorizado, con consentimiento y en horarios permitidos. No se envían mensajes automáticamente.</p>
        {aviso&&<p role="status" className="text-xs text-brand">{aviso}</p>}
      </>}
    </div></div>}
  </section>
}
