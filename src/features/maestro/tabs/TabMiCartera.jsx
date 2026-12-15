import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { collection, getDocs } from 'firebase/firestore'
import { db } from '../../../config/firebase'
import { listarClientesPorComisionista } from '../../../services/clientesService'
import { listarPrestamosPorComisionista } from '../../../services/prestamosService'
import { useAuth } from '../../../context/AuthContext'
import { EtiquetaEstadoCliente } from '../../shared/EtiquetaEstadoCliente'
import { AvatarBusqueda } from '../../shared/AvatarBusqueda'
import { VisorFoto } from '../../shared/VisorFoto'
import { construirLinkWhatsapp } from '../../../utils/whatsapp'
import { solicitudEstaAprobada } from '../../../models/prestamo'
import { calcularResumenCuotas, diaFinanciero } from '../../comisionista/DetalleCliente'
import { WhatsappIcon } from '../../shared/WhatsappIcon'
import RegistroCliente from '../../comisionista/RegistroCliente'
const dinero=n=>new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(n)
const normalizar=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()
export default function TabMiCartera(){
 const {usuarioAuth}=useAuth()
 const [clientes,setClientes]=useState([])
 const [prestamos,setPrestamos]=useState([])
 const [cronogramas,setCronogramas]=useState({})
 const [busqueda,setBusqueda]=useState('')
 const [listaAbierta,setListaAbierta]=useState(false)
 const [limite,setLimite]=useState(5)
 const [cargando,setCargando]=useState(true)
 const [error,setError]=useState(null)
 const [modalNuevoCliente,setModalNuevoCliente]=useState(false)
 const [foto,setFoto]=useState(null)
 const [hoy,setHoy]=useState(()=>diaFinanciero(new Date()))
 async function cargar(){
  if(!usuarioAuth?.uid)return
  setCargando(true);setError(null)
  try{
   const [cs,ps]=await Promise.all([listarClientesPorComisionista(usuarioAuth.uid),listarPrestamosPorComisionista(usuarioAuth.uid)])
   setClientes([...cs].sort((a,b)=>String(a.nombre||'').localeCompare(String(b.nombre||''),'es',{sensitivity:'base'})))
   setPrestamos(ps.filter(p=>solicitudEstaAprobada(p)&&!p.renovado))
   setCronogramas({})
  }catch(e){console.error(e);setError('No se pudo cargar tu cartera.')}
  finally{setCargando(false)}
 }
 useEffect(()=>{cargar()},[usuarioAuth?.uid])
 useEffect(()=>{const t=setInterval(()=>setHoy(diaFinanciero(new Date())),60000);return()=>clearInterval(t)},[])
 useEffect(()=>{
  let activo=true
  async function leer(){
   for(let i=0;i<prestamos.length;i+=10){
    if(!activo)return
    const bloque=await Promise.all(prestamos.slice(i,i+10).map(async p=>{try{const s=await getDocs(collection(db,'prestamos',p.id,'cuotas'));return [p.id,{cuotas:s.docs.map(d=>({id:d.id,...d.data()}))}]}catch{return [p.id,{error:true}]}}))
    if(activo)setCronogramas(prev=>({...prev,...Object.fromEntries(bloque)}))
   }
  }
  leer();return()=>{activo=false}
 },[prestamos])
 const filas=clientes.map(c=>{
  const propios=prestamos.filter(p=>p.clienteId===c.id)
  const activos=propios.filter(p=>{const r=calcularResumenCuotas(p,cronogramas[p.id],hoy);return !(Number(p.totalCuotas)>0&&(r?.pagadas??Number(p.cuotasPagadas||0))>=Number(p.totalCuotas))})
  const rs=activos.map(p=>calcularResumenCuotas(p,cronogramas[p.id],hoy)),ok=rs.every(Boolean)
  return {c,activos:activos.length,saldo:ok?rs.reduce((s,r)=>s+r.saldo,0):null,vencidas:ok?rs.reduce((s,r)=>s+r.nVencidas,0):null}
 })
 const termino=normalizar(busqueda)
 const digitos=termino.replace(/\D/g,'')
 const numerico=/^[\d\s()+.-]+$/.test(termino)&&digitos.length>0
 const filtrados=!termino?(listaAbierta?filas:[]):filas.filter(({c})=>{
  if(numerico)return [c.dni,c.telefono].some(v=>String(v??'').replace(/\D/g,'').startsWith(digitos))
  const palabras=normalizar(c.nombre).split(/\s+/)
  return termino.split(/\s+/).every(t=>palabras.some(p=>p.startsWith(t)))
 })
 const visibles=filtrados.slice(0,limite)
 const listo=!cargando&&!error&&filas.every(f=>f.saldo!==null)
 return <section className="space-y-4">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-brand">Cartera del Maestro</p><h2 className="text-xl font-extrabold">Mis clientes</h2><p className="text-xs text-ink-soft">Registra clientes y préstamos directamente.</p></div><button type="button" onClick={()=>setModalNuevoCliente(true)} className="rounded-xl bg-brand px-4 py-3 text-sm font-bold text-white">+ Nuevo cliente</button></div>
  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
   {[['Clientes registrados',cargando||error?'—':clientes.length],['Préstamos activos',listo?filas.reduce((s,f)=>s+f.activos,0):'—'],['Saldo pendiente',listo?dinero(filas.reduce((s,f)=>s+f.saldo,0)):'—']].map(([label,v])=>label==='Clientes registrados'?<button key={label} type="button" aria-expanded={listaAbierta&&!termino} aria-controls="lista-mi-cartera" disabled={cargando||!!error} onClick={()=>{setBusqueda('');setListaAbierta(termino?true:!listaAbierta);setLimite(5)}} className="rounded-xl border border-brand/30 bg-surface p-3 text-left hover:bg-brand-soft"><p className="text-xs text-ink-soft">{label}</p><p className="money mt-1 text-lg font-extrabold text-brand">{v}</p><p className="mt-1 text-xs font-bold text-brand">{listaAbierta&&!termino?'Ocultar clientes ⌃':'Ver clientes ⌄'}</p></button>:<div key={label} className="rounded-xl border border-line bg-surface p-3"><p className="text-xs text-ink-soft">{label}</p><p className="money mt-1 text-lg font-extrabold text-brand">{v}</p></div>)}
  </div>
  <div className="rounded-xl border border-line bg-surface p-3"><label htmlFor="buscar-mi-cartera" className="mb-2 block text-sm font-bold">Buscar cliente</label><input id="buscar-mi-cartera" type="search" value={busqueda} onChange={e=>{setBusqueda(e.target.value);setListaAbierta(false);setLimite(5)}} placeholder="Nombre, DNI o celular" className="w-full rounded-lg border border-line bg-paper p-3 text-sm"/></div>
  {cargando?<p role="status" className="text-sm text-ink-soft">Cargando cartera…</p>:error?<p role="alert" className="text-sm text-danger">{error} <button type="button" onClick={cargar} className="underline">Reintentar</button></p>:!termino&&!listaAbierta?<div className="rounded-xl border border-dashed border-line p-5 text-center text-sm text-ink-soft">Escribe un nombre, DNI o celular para encontrar un cliente.</div>:<>
   <p id="lista-mi-cartera" className="text-xs text-ink-soft">Mostrando {visibles.length} de {filtrados.length} clientes</p>
   {!filtrados.length&&<p className="rounded-xl border border-dashed border-line p-5 text-center text-sm text-ink-soft">{clientes.length?'No se encontraron clientes.':'Todavía no registraste clientes propios.'}</p>}
   {!!filtrados.length&&<div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">{visibles.map(({c,activos,saldo,vencidas})=>{
    const whatsapp=construirLinkWhatsapp(c.telefono)
    return <article key={c.id} className="fila-cliente-compacta p-4">
      <div className="fila-cliente-identidad flex min-w-0 items-center gap-3"><AvatarBusqueda cliente={c} onVer={setFoto}/><Link to={'/clientes/'+c.id} className="min-w-0 flex-1"><p className="break-words font-bold text-ink">{c.nombre||'Sin nombre'}</p><EtiquetaEstadoCliente estado={c.estado}/></Link></div>
      <div><p className="text-xs text-ink-soft">Saldo pendiente</p><p className="money font-bold text-brand">{saldo===null?'—':dinero(saldo)}</p></div>
      <div><p className="text-xs text-ink-soft">Cuotas vencidas</p><p className={'font-bold '+(vencidas>0?'text-danger':'text-ink')}>{vencidas??'—'}</p></div>
      <div><p className="text-xs text-ink-soft">Préstamos activos</p><p className="font-bold">{activos}</p></div>
      <div className="fila-cliente-acciones flex flex-wrap gap-2"><Link to={'/clientes/'+c.id} className="flex-1 whitespace-nowrap rounded-lg bg-brand px-3 py-2 text-center text-xs font-bold text-white">Ver ficha ›</Link>{whatsapp&&<a href={whatsapp} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 rounded-lg border border-success/20 bg-success-soft px-3 py-2 text-xs font-bold text-success"><WhatsappIcon className="h-4 w-4"/>WhatsApp</a>}</div>
    </article>
   })}</div>}
   {limite<filtrados.length&&<button type="button" onClick={()=>setLimite(n=>n+5)} className="w-full rounded-xl border border-brand/30 bg-brand-soft p-3 text-sm font-bold text-brand">Ver {Math.min(5,filtrados.length-limite)} clientes más ↓</button>}
   {limite>5&&<button type="button" onClick={()=>setLimite(5)} className="w-full p-2 text-sm font-bold text-brand">Mostrar menos ↑</button>}
  </>}
  {foto&&<VisorFoto url={foto.url} titulo={foto.titulo} onCerrar={()=>setFoto(null)}/>}
  {modalNuevoCliente&&<RegistroCliente onCerrar={()=>setModalNuevoCliente(false)} onGuardado={()=>{setModalNuevoCliente(false);cargar()}}/>}
 </section>
}
