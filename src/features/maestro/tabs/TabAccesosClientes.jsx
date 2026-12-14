import { useCallback, useEffect, useState } from 'react'
import { portalClientes } from '../../../services/portalClientesService'
export default function TabAccesosClientes(){
  const [clientes,setClientes]=useState([]),[busqueda,setBusqueda]=useState(''),[error,setError]=useState(''),[ocupado,setOcupado]=useState(false),[credencial,setCredencial]=useState(null)
  const cargar=useCallback(async()=>{setOcupado(true);setError('');try{setClientes((await portalClientes('listar')).clientes.sort((a,b)=>(a.nombre||'').localeCompare(b.nombre||'')))}catch(e){setError(e.message)}finally{setOcupado(false)}},[])
  useEffect(()=>{cargar()},[cargar])
  async function operar(c,accion){
    if(!window.confirm('¿Confirmas '+accion+' el acceso de '+c.nombre+'?'))return
    setOcupado(true);setError('');setCredencial(null)
    try{const r=await portalClientes(accion,c.id);if(r.pin)setCredencial({nombre:c.nombre,dni:c.dni,pin:r.pin});await cargar()}catch(e){setError(e.message)}finally{setOcupado(false)}
  }
  const filtrados=clientes.filter(c=>[c.nombre,c.dni].some(v=>String(v||'').toLowerCase().includes(busqueda.toLowerCase().trim())))
  return <section className="space-y-4"><h2 className="font-bold text-ink">Accesos de clientes ({clientes.length})</h2><p className="text-sm text-ink-soft">Habilita una cuenta individual de consulta. Cada cliente ingresa con su DNI y PIN y solo ve sus propios préstamos.</p>
  <input type="search" placeholder="Buscar por nombre o DNI" value={busqueda} onChange={e=>setBusqueda(e.target.value)} className="w-full rounded-xl border border-line bg-surface p-3"/>
  {error&&<p role="alert" className="text-danger">{error}</p>}{ocupado&&<p>Procesando…</p>}
  {credencial&&<div className="rounded-xl border border-brand bg-surface p-4 space-y-2"><p className="font-bold">Acceso de {credencial.nombre}</p><p>DNI: {credencial.dni}</p><p>PIN: {credencial.pin}</p><p className="text-xs">Entrégalo de forma privada tras verificar la identidad. No se volverá a mostrar.</p><button onClick={()=>setCredencial(null)} className="text-brand underline">Cerrar credencial</button></div>}
  {filtrados.map(c=><article key={c.id} className="rounded-xl border border-line bg-surface p-4 space-y-3"><div><p className="font-semibold">{c.nombre}</p><p className="text-sm text-ink-soft">DNI {c.dni} · {c.acceso?(c.acceso.activo?'Activo':'Desactivado'):'Sin acceso'}</p></div><div className="flex flex-wrap gap-2">{!c.acceso?<button disabled={ocupado} onClick={()=>operar(c,'crear')} className="bg-brand text-white rounded-lg px-3 py-2 text-sm">Crear acceso</button>:<><button disabled={ocupado} onClick={()=>operar(c,c.acceso.activo?'desactivar':'activar')} className="border border-line rounded-lg px-3 py-2 text-sm">{c.acceso.activo?'Desactivar':'Activar'}</button><button disabled={ocupado} onClick={()=>operar(c,'restablecer')} className="border border-line rounded-lg px-3 py-2 text-sm">Nuevo PIN</button><a href="/login" target="_blank" rel="noreferrer" className="text-brand text-sm px-3 py-2">Enlace de ingreso</a></>}</div></article>)}
  {!ocupado&&!filtrados.length&&<p>No se encontraron clientes.</p>}</section>
}
