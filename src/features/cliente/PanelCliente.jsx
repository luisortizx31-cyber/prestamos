import { useEffect, useState, useCallback } from 'react'
import { logout } from '../../services/authService'
import { portalClientes } from '../../services/portalClientesService'
const soles=n=>new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(n || 0)
const fecha=f=>f ? f.split('-').reverse().join('/') : 'Sin fecha'
const estado={pendiente:'Pendiente',por_verificar:'Por verificar',pagado:'Pagado'}
export default function PanelCliente(){
  const [datos,setDatos]=useState(null),[error,setError]=useState(''),[cargando,setCargando]=useState(true),[tab,setTab]=useState('inicio')
  const cargar=useCallback(async()=>{setCargando(true);setError('');try{setDatos(await portalClientes('consulta'))}catch(e){setDatos(null);setError(e.message)}finally{setCargando(false)}},[])
  useEffect(()=>{cargar()},[cargar])
  const prestamos=datos?.prestamos || []
  const cuotas=prestamos.filter(p=>p.estado==='aprobado'&&!p.renovado).flatMap(p=>p.cuotas.map(c=>({...c,prestamo:p.id})))
  const hoy=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
  const pendientes=cuotas.filter(c=>c.estado==='pendiente').sort((a,b)=>(a.fecha||'').localeCompare(b.fecha||''))
  const atrasadas=pendientes.filter(c=>c.fecha&&c.fecha<hoy)
  const verificar=cuotas.filter(c=>c.estado==='por_verificar')
  const pagadas=prestamos.flatMap(p=>p.cuotas.filter(c=>c.estado==='pagado').map(c=>({...c,prestamo:p.id})))
  const total=arr=>arr.reduce((s,c)=>s+Number(c.monto||0),0)
  return <div className="min-h-screen bg-paper text-ink">
    <header className="bg-brand text-white px-5 py-6"><div className="mx-auto max-w-2xl flex justify-between items-center gap-4"><div><p className="text-xs uppercase tracking-widest">Préstamos Jhairo · Cliente</p><h1 className="text-xl font-bold mt-1">{datos?.nombre || 'Mi cuenta'}</h1></div><button onClick={logout} className="rounded-xl border border-white/40 px-3 py-2 text-sm">Salir</button></div></header>
    <nav className="flex overflow-x-auto bg-surface border-b border-line justify-center">{[['inicio','Inicio'],['prestamos','Préstamos'],['pagos','Mis pagos']].map(([id,label])=><button key={id} onClick={()=>setTab(id)} className={'px-4 py-3 border-b-2 text-sm '+(tab===id?'border-brand text-brand font-semibold':'border-transparent text-ink-soft')}>{label}</button>)}</nav>
    <main className="mx-auto max-w-2xl p-4 space-y-4">
      <button onClick={cargar} disabled={cargando} className="text-sm text-brand underline">Actualizar información</button>
      {cargando&&<p>Cargando…</p>}{error&&<p role="alert" className="text-danger">{error}</p>}
      {!cargando&&datos&&<>
      {tab==='inicio'&&<><div className="grid grid-cols-2 gap-3">{[['Cuotas pendientes',soles(total(pendientes))],['Cuotas vencidas',soles(total(atrasadas))],['Por verificar',soles(total(verificar))],['Pagos registrados',soles(total(pagadas))]].map(([label,val])=><div key={label} className="rounded-2xl border border-line bg-surface p-4"><p className="text-xs text-ink-soft">{label}</p><p className="text-xl font-bold mt-1">{val}</p></div>)}</div><section className="rounded-2xl border border-line bg-surface p-4"><h2 className="font-semibold">Próxima cuota pendiente</h2>{pendientes[0]?<p className="mt-2">{soles(pendientes[0].monto)} · {fecha(pendientes[0].fecha)}</p>:<p className="text-ink-soft mt-2">No hay cuotas pendientes.</p>}</section><p className="text-xs text-ink-soft">Los pagos por verificar aún no están confirmados. Los importes corresponden al cronograma registrado.</p></>}
      {tab==='prestamos'&&(prestamos.length?prestamos.map(p=><section key={p.id} className="rounded-2xl border border-line bg-surface p-4 space-y-3"><h2 className="font-semibold">Préstamo de {soles(p.montoPrestado)}</h2><p className="text-sm text-ink-soft">{fecha(p.fecha)} · {p.renovado?'Renovado':p.estado}</p>{p.cuotas.map(c=><div key={c.numero} className="flex justify-between gap-2 border-t border-line pt-2 text-sm"><span>Cuota {c.numero}<br/>{fecha(c.fecha)}</span><span className="text-right">{soles(c.monto)}<br/>{c.estado==='pendiente'&&c.fecha&&c.fecha<hoy?'Vencida':estado[c.estado]||c.estado}</span></div>)}</section>):<p>No tienes préstamos registrados.</p>)}
      {tab==='pagos'&&([...pagadas,...verificar].length?[...pagadas,...verificar].map(c=><div key={c.prestamo+'-'+c.numero} className="rounded-xl bg-surface border border-line p-4 flex justify-between"><span>Cuota {c.numero}<br/><small>Vencimiento: {fecha(c.fecha)}</small></span><span className="text-right">{soles(c.monto)}<br/><small>{estado[c.estado]}</small></span></div>):<p>No hay pagos registrados.</p>)}
      </>}
    </main>
  </div>
}
