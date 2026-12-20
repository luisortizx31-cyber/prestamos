import { BuscadorDestacado } from '../shared/BuscadorDestacado'
import { CabeceraCompacta } from '../shared/CabeceraCompacta'
import { AvatarBusqueda } from '../shared/AvatarBusqueda'
import { VisorFoto } from '../shared/VisorFoto'
import { calcularResumenCuotas, diaFinanciero } from '../comisionista/DetalleCliente'
import { numeroVisible } from '../../services/numeracionPrestamos'
import { FotoPerfilCliente } from '../shared/FotoPerfilCliente'
import { subirFotoPerfilCliente } from '../../services/storageService'
import { useEffect, useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { doc, getDoc, updateDoc, collection, getDocs } from 'firebase/firestore'
import { db } from '../../config/firebase'
import { listarClientesPorComisionista } from '../../services/clientesService'
import { listarPrestamosPorComisionista } from '../../services/prestamosService'
import { EtiquetaEstadoCliente } from '../shared/EtiquetaEstadoCliente'
import {
  TIPO_CUOTA_LABELS,
  ESTADO_SOLICITUD,
  solicitudEstaAprobada,
} from '../../models/prestamo'
import { construirLinkWhatsapp } from '../../utils/whatsapp'
import { WhatsappIcon } from '../shared/WhatsappIcon'

export default function DetalleComisionista() {
  const { comisionistaId } = useParams()
  const navigate = useNavigate()
  const [comisionista, setComisionista] = useState(null)
  const [clientes, setClientes] = useState([])
  const [prestamos, setPrestamos] = useState([])
  const [totales, setTotales] = useState({ prestado: 0, seguro: 0 })
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState(null)
  const [vista, setVista] = useState('clientes')
  const [busqueda,setBusqueda]=useState('')
  const [filtroPrestamo,setFiltroPrestamo]=useState('activos')
  const [cronogramas,setCronogramas]=useState({})
  const [foto,setFoto]=useState(null)
  const [hoy,setHoy]=useState(()=>diaFinanciero(new Date()))

  async function cargar() {
    setCargando(true)
    setErrorCarga(null)
    try {
      const [snapComisionista, listaClientes, listaPrestamos] = await Promise.all([
        getDoc(doc(db, 'usuarios', comisionistaId)),
        listarClientesPorComisionista(comisionistaId),
        listarPrestamosPorComisionista(comisionistaId),
      ])

      if (snapComisionista.exists()) {
        setComisionista({ id: snapComisionista.id, ...snapComisionista.data() })
      }
      // Orden alfabetico: mas facil de recorrer que el orden que devuelve
      // Firestore, que no tiene relacion con cuando se registraron.
      setClientes(
        [...listaClientes].sort((a, b) =>
          (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' })
        )
      )
      setPrestamos(listaPrestamos)
      setTotales({
        prestado: listaPrestamos.filter(solicitudEstaAprobada).reduce((acc, p) => acc + (p.montoPrestado || 0), 0),
        seguro: listaPrestamos.filter(solicitudEstaAprobada).reduce((acc, p) => acc + (p.montoSeguro || 0), 0),
      })
    } catch (err) {
      console.error('[DetalleComisionista]', err)
      setErrorCarga(
        err.code === 'permission-denied'
          ? 'No tienes permiso para ver este comisionista.'
          : 'Ocurrio un error al cargar los datos.'
      )
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comisionistaId])

  useEffect(()=>{
    let vigente=true
    setCronogramas({})
    // Leer en grupos pequeños para no saturar el navegador.
    async function leer(){
      for(let i=0;i<prestamos.length;i+=10){
        if(!vigente)return
        const bloque=await Promise.all(prestamos.slice(i,i+10).map(async p=>{
          try{const s=await getDocs(collection(db,'prestamos',p.id,'cuotas'));return [p.id,{cuotas:s.docs.map(d=>({id:d.id,...d.data()}))}]}catch{return [p.id,{error:true}]}
        }))
        if(vigente)setCronogramas(prev=>({...prev,...Object.fromEntries(bloque)}))
      }
    }
    leer()
    return ()=>{vigente=false}
  },[prestamos])
  useEffect(()=>{const t=setInterval(()=>setHoy(diaFinanciero(new Date())),60000);return ()=>clearInterval(t)},[])
  const normalizar=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()
  const q=normalizar(busqueda)
  const clientesFiltrados=clientes.filter(c=>[c.nombre,c.dni,c.telefono].some(v=>q.split(/\s+/).every(palabra=>normalizar(v).includes(palabra))))
  const clientesIds=new Set(clientesFiltrados.map(c=>c.id))
  const activos=prestamos.filter(p=>esPrestamoActivo(p,cronogramas[p.id],hoy))
  const pendientes=prestamos.filter(p=>p.estadoSolicitud===ESTADO_SOLICITUD.PENDIENTE)
  const historial=prestamos.filter(p=>!activos.includes(p)&&!pendientes.includes(p))
  const listaPrestamos=(filtroPrestamo==='activos'?activos:filtroPrestamo==='pendientes'?pendientes:historial.filter(p=>filtroPrestamo==='historial'||(filtroPrestamo==='renovados'?p.renovado:filtroPrestamo==='rechazados'?p.estadoSolicitud===ESTADO_SOLICITUD.RECHAZADO:solicitudEstaAprobada(p)&&!p.renovado))).filter(p=>!q||clientesIds.has(p.clienteId)||normalizar(numeroVisible(p)).includes(q))
  const totalActivos=activos.map(p=>calcularResumenCuotas(p,cronogramas[p.id],hoy))
  const totalListo=totalActivos.every(Boolean)
  const dinero=n=>new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(n)
  const sumar=(arr,k)=>arr.reduce((s,r)=>s+(r?.[k]||0),0)
  if (cargando) {
    return (
      <div className="flex min-h-screen items-center justify-center text-ink-soft">
        Cargando...
      </div>
    )
  }

  if (errorCarga) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-danger font-medium">{errorCarga}</p>
        <button
          onClick={() => navigate('/?vista=comisionistas',{replace:true})}
          className="rounded-lg border border-line px-4 py-2 text-sm text-ink-soft"
        >
          ← Volver
        </button>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-paper pb-10">
      <CabeceraCompacta titulo="Comisionista" onVolver={()=>navigate('/?vista=comisionistas',{replace:true})} etiquetaVolver="Volver a comisionistas"/>
      <main className="contenido-adaptable mx-auto max-w-2xl p-4 space-y-4">
        <section className="overflow-hidden rounded-3xl border border-line bg-surface shadow-sm">
          <div className="relative bg-gradient-to-br from-brand-dark via-brand to-[#0c261d] px-4 pb-14 pt-6 text-center">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-white/70">Comisionista</p>
          </div>
          <div className="relative z-10 -mt-12 flex flex-col items-center px-4 pb-4 text-center">
            {comisionista&&<FotoPerfilCliente key={comisionistaId} fotoUrl={comisionista.fotoUrl} nombre={comisionista.nombre} onGuardar={async blob=>{
              const fotoUrl=blob?await subirFotoPerfilCliente('comisionista_'+comisionistaId,blob):null
              await updateDoc(doc(db,'usuarios',comisionistaId),{fotoUrl})
              setComisionista(prev=>prev?.id===comisionistaId?{...prev,fotoUrl}:prev)
            }}/>}
            <h1 className="mt-2 break-words text-xl font-extrabold text-ink">{comisionista?.nombre || 'Sin nombre'}</h1>
            {comisionista && <span className={'mt-2 rounded-full px-2.5 py-1 text-xs font-bold ' + (comisionista.activo === false ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success')}>{comisionista.activo === false ? 'Inactivo' : 'Activo'}</span>}
          </div>
        </section>
        <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-ink-soft">Contacto</h2>
          {comisionista?.telefono ? <>
            <p className="money mb-3 text-lg font-bold text-ink">📱 {comisionista.telefono}</p>
            <div className="grid grid-cols-2 gap-2">
              {construirLinkWhatsapp(comisionista.telefono) && <a href={construirLinkWhatsapp(comisionista.telefono)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-success py-3 text-center text-sm font-bold text-white"><WhatsappIcon className="h-4 w-4" /> WhatsApp</a>}
              <a href={'tel:' + String(comisionista.telefono).replace(/[^\d+]/g, '')} className="rounded-xl border border-line bg-paper py-3 text-center text-sm font-bold text-ink">📞 Llamar</a>
            </div>
          </> : <p className="text-sm text-ink-soft">Sin celular registrado.</p>}
        </section>
        <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-ink-soft">Datos personales</h2>
          <dl className="divide-y divide-line text-sm">
            {[['DNI',comisionista?.dni],['Dirección',comisionista?.direccion],['Fecha de registro',comisionista?.creadoEn?.toDate ? comisionista.creadoEn.toDate().toLocaleDateString('es-PE') : null]].map(([label,valor])=><div key={label} className="flex items-start justify-between gap-3 py-2.5"><dt className="text-ink-soft">{label}</dt><dd className="min-w-0 break-words text-right font-bold text-ink">{valor || '—'}</dd></div>)}
          </dl>
        </section>
        <section className="space-y-3">
          <div className="rounded-2xl bg-brand p-5 text-white"><p className="text-xs font-bold text-white/80 uppercase tracking-wide">Saldo pendiente de la cartera activa</p><p className="money mt-1 text-3xl font-extrabold">{totalListo?dinero(sumar(totalActivos,'saldo')):'—'}</p>{!totalListo&&<p className="text-xs text-white/80">Consultando cronogramas o datos no disponibles.</p>}<div className="mt-3 grid grid-cols-2 gap-3 border-t border-white/20 pt-3"><div><p className="text-xs text-white/80">Clientes registrados</p><p className="text-xl font-bold">{clientes.length}</p></div><div><p className="text-xs text-white/80">Préstamos activos</p><p className="text-xl font-bold">{activos.length}</p></div></div></div>
          <div className="grid grid-cols-2 gap-3">{[['Capital aprobado histórico',dinero(totales.prestado)],['Seguro pactado histórico',dinero(totales.seguro)],['Importe vencido actual',totalListo?dinero(sumar(totalActivos,'vencido')):'—'],['Cuotas vencidas',totalListo?sumar(totalActivos,'nVencidas'):'—']].map(([label,val])=><div key={label} className="rounded-xl border border-line bg-surface p-3"><p className="text-xs text-ink-soft">{label}</p><p className="money mt-1 text-lg font-extrabold text-brand">{val}</p></div>)}</div>
        </section>
        <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-xl font-extrabold">Cartera del comisionista</h2><p className="text-xs text-ink-soft">{clientes.length} clientes · {prestamos.length} préstamos registrados</p></div><button type="button" onClick={cargar} className="rounded-lg border border-line px-3 py-2 text-xs font-bold text-brand">Actualizar</button></div>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-paper p-1">{[['clientes','Clientes'],['prestamos','Préstamos'],['cobranzas','Cobranzas']].map(([id,label])=><button key={id} type="button" aria-pressed={vista===id} onClick={()=>{setVista(id);setBusqueda('')}} className={'rounded-lg py-3 text-sm font-bold '+(vista===id?'bg-brand text-white':'text-ink-soft')}>{label}</button>)}</div>
          {vista!=='cobranzas'&&<BuscadorDestacado titulo={vista==='clientes'?'Buscar cliente':'Buscar préstamo'} value={busqueda} onChange={e=>setBusqueda(e.target.value)} onClear={()=>setBusqueda('')} placeholder={vista==='clientes'?'Nombre, DNI o celular':'Cliente o número de préstamo'}/>}
          {vista==='clientes'&&<>
            <p className="text-xs text-ink-soft">{clientesFiltrados.length} clientes encontrados</p>
            <div className="overflow-hidden rounded-xl border border-line bg-surface divide-y divide-line">{clientesFiltrados.map(c=>{
              const propios=activos.filter(p=>p.clienteId===c.id),rs=propios.map(p=>calcularResumenCuotas(p,cronogramas[p.id],hoy)),ok=rs.every(Boolean)
              const whatsapp=construirLinkWhatsapp(c.telefono)
              const vencidas=ok?sumar(rs,'nVencidas'):null
              return <article key={c.id} className="fila-cliente-compacta p-3">
                <div className="fila-cliente-identidad flex min-w-0 items-center gap-3"><AvatarBusqueda cliente={c} onVer={setFoto}/><Link to={'/clientes/'+c.id} className="min-w-0 flex-1"><p className="break-words font-bold">{c.nombre||'Sin nombre'}</p><EtiquetaEstadoCliente estado={c.estado}/></Link></div>
                <div className="min-w-0"><p className="text-xs text-ink-soft">Saldo pendiente</p><p className="money text-base font-bold text-brand">{ok?dinero(sumar(rs,'saldo')):'—'}</p></div>
                <div className="min-w-0"><p className="text-xs text-ink-soft">Cuotas vencidas</p><p className={'font-bold '+(vencidas>0?'text-danger':'text-ink')}>{vencidas??'—'}</p></div>
                <div className="min-w-0"><p className="text-xs text-ink-soft">Préstamos activos</p><p className="font-bold">{propios.length}</p></div>
                <div className="fila-cliente-acciones flex flex-wrap gap-2"><Link to={'/clientes/'+c.id} className="flex-1 rounded-lg bg-brand-soft px-3 py-2 text-center text-xs font-bold text-brand">Ver ficha ›</Link>{whatsapp&&<a href={whatsapp} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 rounded-lg border border-success/20 bg-success-soft px-3 py-2 text-xs font-bold text-success"><WhatsappIcon className="h-4 w-4"/>WhatsApp</a>}</div>
              </article>
            })}</div>{!clientesFiltrados.length&&<p className="text-sm text-ink-soft">No se encontraron clientes.</p>}
          </>}
          {vista==='prestamos'&&<>
            <div className="flex flex-wrap gap-2">{[['activos','Activos',activos.length],['pendientes','Por aprobar',pendientes.length],['historial','Historial',historial.length]].map(([id,label,n])=><button type="button" key={id} onClick={()=>setFiltroPrestamo(id)} className={'flex-1 rounded-lg border border-line py-2 text-xs font-bold '+((filtroPrestamo===id||(id==='historial'&&['cancelados','renovados','rechazados'].includes(filtroPrestamo)))?'bg-brand text-white':'bg-paper')}>{label} ({n})</button>)}</div>
            {['historial','cancelados','renovados','rechazados'].includes(filtroPrestamo)&&<div className="flex flex-wrap gap-2">{[['historial','Todos'],['cancelados','Cancelados'],['renovados','Renovados'],['rechazados','Rechazados']].map(([id,label])=><button type="button" key={id} onClick={()=>setFiltroPrestamo(id)} className={'rounded-lg border border-line px-3 py-2 text-xs font-bold '+(filtroPrestamo===id?'bg-brand-soft text-brand':'bg-surface')}>{label}</button>)}</div>}
            <div className="space-y-3">{[...new Set(listaPrestamos.map(p=>p.clienteId))].sort((a,b)=>(clientes.find(c=>c.id===a)?.nombre||'').localeCompare(clientes.find(c=>c.id===b)?.nombre||'','es')).map(id=>{
              const cliente=clientes.find(c=>c.id===id)
              const grupo=listaPrestamos.filter(p=>p.clienteId===id).sort((a,b)=>(a.numeroCliente||0)-(b.numeroCliente||0))
              return <section key={id} className="overflow-hidden rounded-xl border border-line bg-surface">
                <div className="flex items-center gap-3 bg-brand-soft p-3">{cliente&&<AvatarBusqueda cliente={cliente} onVer={setFoto}/>}<Link to={'/clientes/'+id} className="min-w-0 flex-1"><p className="break-words font-bold text-brand">{cliente?.nombre||'Cliente'}</p><p className="text-xs text-ink-soft">{grupo.length} préstamo(s) en esta lista</p></Link><Link to={'/clientes/'+id+'?seccion=prestamos'} className="shrink-0 text-xs font-bold text-brand">Ver cartera ›</Link></div>
                <div className="divide-y divide-line">{grupo.map(p=>{
                  const r=calcularResumenCuotas(p,cronogramas[p.id],hoy)
                  const estado=p.estadoSolicitud===ESTADO_SOLICITUD.RECHAZADO?'Rechazado':p.estadoSolicitud===ESTADO_SOLICITUD.PENDIENTE?'Por aprobar':p.renovado?'Renovado':!esPrestamoActivo(p,cronogramas[p.id],hoy)?'Cancelado':!r?'Sin verificar':r.nVencidas?'Vencido':r.venceHoy?'Vence hoy':r.revision?'Por verificar':'Al día'
                  const numero=Number.isSafeInteger(p.numeroCliente)&&p.numeroCliente>0?'N.º '+String(p.numeroCliente).padStart(3,'0'):'—'
                  const vigente=esPrestamoActivo(p,cronogramas[p.id],hoy)
                  return <div key={p.id} className="flex flex-wrap items-center gap-x-5 gap-y-3 p-4">
                    <div className="min-w-[110px] flex-1"><p className="text-xs text-ink-soft">Préstamo {numero}</p><p className="money text-lg font-bold">{dinero(Number(p.montoPrestado||0))}</p><p className="text-xs text-ink-soft">{TIPO_CUOTA_LABELS[p.tipoCuota]||'—'}</p></div>
                    <div className="min-w-[110px] flex-1"><p className="text-xs text-ink-soft">Saldo pendiente</p><p className="money font-bold text-brand">{vigente&&r?dinero(r.saldo):estado==='Cancelado'?dinero(0):'—'}</p></div>
                    <div className="min-w-[95px] flex-1"><p className={'text-xs font-bold '+(estado==='Vencido'||estado==='Rechazado'?'text-danger':'text-brand')}>{estado}</p><p className="text-xs text-ink-soft">{r?.nVencidas? r.nVencidas+' vencidas · '+r.atraso+' días':(r?.pagadas??p.cuotasPagadas??0)+'/'+(p.totalCuotas||0)+' pagadas'}</p></div>
                    <Link to={'/prestamos/'+p.id+'/cuotas'} className="rounded-lg border border-brand/20 bg-brand-soft px-3 py-2 text-xs font-bold text-brand">Ver detalle ›</Link>
                  </div>
                })}</div>
              </section>
            })}</div>
            {!listaPrestamos.length&&<p className="text-sm text-ink-soft">No hay préstamos en esta categoría.</p>}
          </>}
          {vista==='cobranzas'&&<div className="rounded-xl bg-paper p-4 space-y-2"><p className="font-bold">Cobranzas de esta cartera</p><p className="text-xs text-ink-soft">Consulta vencimientos y prepara recordatorios desde el centro de cobranzas del Maestro.</p><Link to={'/?vista=vencimientos&comisionista='+encodeURIComponent(comisionistaId)} className="block rounded-lg bg-brand p-3 text-center text-sm font-bold text-white">Abrir centro de cobranzas ›</Link></div>}
        </section>
        {foto&&<VisorFoto url={foto.url} titulo={foto.titulo} onCerrar={()=>setFoto(null)}/>}
      </main>
    </div>
  )
}

function esPrestamoActivo(p,datos,hoy){
  const r=calcularResumenCuotas(p,datos,hoy)
  const total=Number(p.totalCuotas||0)
  return solicitudEstaAprobada(p)&&!p.renovado&&!(total>0&&(r?r.pagadas:Number(p.cuotasPagadas||0))>=total)
}
