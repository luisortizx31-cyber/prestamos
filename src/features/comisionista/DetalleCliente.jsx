import { detalleRenovacion, importeRegistrado } from '../../utils/detalleRenovacion'
import { resumirCobranzaCliente } from '../../utils/cobranzaCliente'
import { BuscadorDestacado } from '../shared/BuscadorDestacado'
import { diaFinanciero, calcularResumenCuotas, calcularHistorialPagos } from '../../utils/historialPagos'
export { diaFinanciero, calcularResumenCuotas } from '../../utils/historialPagos'
import { CabeceraCompacta } from '../shared/CabeceraCompacta'
import { numeroVisible, numeracionPrestamos } from '../../services/numeracionPrestamos'
import { useEffect, useState } from 'react'
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom'
import { doc, getDoc, getDocs, getDocFromServer, getDocsFromServer, collection, query, where, onSnapshot, updateDoc } from 'firebase/firestore'
import { db, storage } from '../../config/firebase'
import { ref, list, getDownloadURL, uploadBytes } from 'firebase/storage'
import { actualizarFotosDni } from '../../services/clientesService'
import { comprimirImagen } from '../../utils/imageCompress'
import { recalcularEstadoCliente } from '../../services/clienteEstadoService'
import { EtiquetaEstadoCliente } from '../shared/EtiquetaEstadoCliente'
import { BotonOfrecerRenovacion } from '../shared/BotonOfrecerRenovacion'
import { BotonEditarPrestamo } from '../shared/BotonEditarPrestamo'
import { ModalCobro } from '../shared/ModalCobro'
import { ModalRecalendarizar } from '../shared/ModalRecalendarizar'
import { ConfirmarClaveMaestro } from '../shared/ConfirmarClaveMaestro'
import { WhatsappIcon } from '../shared/WhatsappIcon'
import RegistroPrestamo from './RegistroPrestamo'
import EditarCliente from './EditarCliente'
import { FotoPerfilCliente } from '../shared/FotoPerfilCliente'
import { EditorFotosDocumento } from '../shared/EditorFotosDocumento'
import { subirFotoPerfilCliente } from '../../services/storageService'
import { useAuth } from '../../context/AuthContext'
import { useRole } from '../../hooks/useRole'
import {
  TIPO_CUOTA,
  TIPO_CUOTA_LABELS,
  ESTADO_SOLICITUD,
  ESTADO_CUOTA,
  METODO_PAGO,
  solicitudEstaAprobada,
} from '../../models/prestamo'
import {
  debeOfrecerRenovacion,
  obtenerPrestamosVigentes,
  MAX_PRESTAMOS_VIGENTES,
} from '../../utils/renovacion'
import { construirLinkWhatsapp } from '../../utils/whatsapp'

export default function DetalleCliente() {
  const { clienteId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { esMaestro } = useRole()
  const solicitudOrigen = esMaestro ? new URLSearchParams(location.search).get('solicitud') : null
  function volverSolicitud(){navigate({pathname:'/',search:'?'+new URLSearchParams({vista:'solicitudes',solicitud:solicitudOrigen}).toString()},{replace:true});window.scrollTo(0,0)}
  const pantallaHistorial = new URLSearchParams(location.search).get('seccion') === 'historial-pagos'
  function abrirHistorialPagos(){const params=new URLSearchParams(location.search);params.set('seccion','historial-pagos');params.delete('prestamo');navigate({pathname:location.pathname,search:'?'+params.toString()},{state:location.state});window.scrollTo(0,0)}
  const pantallaPrestamos = new URLSearchParams(location.search).get('seccion') === 'prestamos'
  function abrirPrestamos(){const params=new URLSearchParams(location.search);params.set('seccion','prestamos');navigate({pathname:location.pathname,search:'?'+params.toString()},{state:location.state});window.scrollTo(0,0)}
  function volverFicha(){const params=new URLSearchParams(location.search);params.delete('seccion');params.delete('prestamo');navigate({pathname:location.pathname,search:params.toString()?'?'+params.toString():''},{replace:true,state:location.state});window.scrollTo(0,0)}
  const prestamoSeleccionadoId=pantallaPrestamos?new URLSearchParams(location.search).get('prestamo'):null
  function abrirPrestamoIndividual(id,desdeVinculado=false){const params=new URLSearchParams(location.search);params.set('seccion','prestamos');params.set('prestamo',id);navigate({pathname:location.pathname,search:'?'+params.toString()},{state:{...location.state,desdeListaPrestamos:true,desdePrestamoVinculado:desdeVinculado}});window.scrollTo(0,0)}
  function volverListaPrestamos(){if(location.state?.desdePrestamoCobros){if(window.history.state?.idx>0)navigate(-1);else navigate(location.state.rutaCobros==='/cobranza-rapida?cliente='+encodeURIComponent(clienteId)?location.state.rutaCobros:location.state.rutaCobros==='/cobranza-rapida'?'/cobranza-rapida':'/checklist-dia',{replace:true,state:{cobrosDia:location.state.cobrosDia}});window.scrollTo(0,0);return}if(location.state?.desdeListaPrestamos){navigate(-1)}else{const params=new URLSearchParams(location.search);params.delete('prestamo');navigate({pathname:location.pathname,search:'?'+params.toString()},{replace:true,state:location.state})}window.scrollTo(0,0)}
  const { usuarioAuth } = useAuth()
  const [cliente, setCliente] = useState(null)
  const [prestamos, setPrestamos] = useState([])
  const [prestamosVerificados,setPrestamosVerificados]=useState(false)
  const [cargando, setCargando] = useState(true)
  const [prestamoExpandido, setPrestamoExpandido] = useState(null)
  const [cuotaActiva, setCuotaActiva] = useState(null) // { cuota, prestamoId }
  const [recalendarizacionActiva, setRecalendarizacionActiva] = useState(null) // { cuota, prestamoId }
  // Cuando el Maestro cobra o recalendariza en un cliente que no es
  // suyo, primero se le pide reconfirmar su PIN (ver
  // ConfirmarClaveMaestro.jsx) — esto guarda la accion en espera.
  const [confirmacionPendiente, setConfirmacionPendiente] = useState(null) // { accion, cuota, prestamoId }
  // Separa los prestamos ya cancelados (pagados por completo) de los
  // demas, para que no se mezclen en la misma lista.
  const [vistaPrestamos, setVistaPrestamos] = useState('activos')
  const [historialDesplegado,setHistorialDesplegado]=useState(false)
  const [filtroHistorial,setFiltroHistorial]=useState('todos')
  const [buscarHistorial,setBuscarHistorial]=useState('') // 'activos' | 'renovados' | 'cancelados' | 'rechazados'
  // Formularios de prestamo (nuevo/editar/renovar) y de editar cliente:
  // se abren como modal encima de esta misma pantalla, y al guardar se
  // vuelve a cargar() para reflejar el cambio sin navegar a ningun lado.
  const [modalPrestamo, setModalPrestamo] = useState(null) // null | { modo, prestamoId? , prestamoOrigenId? }
  const [modalEditarCliente, setModalEditarCliente] = useState(false)
  const [avisoAccionCobros,setAvisoAccionCobros]=useState('')

  async function cargar() {
    setPrestamosVerificados(false)
    try {
      const [snapCliente, snapPrestamos] = await Promise.all([
        solicitudOrigen?getDocFromServer(doc(db,'clientes',clienteId)):getDoc(doc(db, 'clientes', clienteId)),
        (solicitudOrigen?getDocsFromServer:getDocs)(query(collection(db,'prestamos'),where('clienteId','==',clienteId))),
      ])
      if (snapCliente.exists()) {
        setCliente({ id: snapCliente.id, ...snapCliente.data() })
      }
      const listaPrestamos=snapPrestamos.docs.map(d=>({id:d.id,...d.data()}))
      setPrestamos(listaPrestamos)
      setPrestamosVerificados(!snapPrestamos.metadata.fromCache&&!snapPrestamos.metadata.hasPendingWrites)
      if(solicitudOrigen)return // La evaluación de la solicitud es una consulta de solo lectura.
      // Recuperar números pendientes de préstamos creados tras inicializar el contador.
      for(const p of listaPrestamos.filter(p=>!p.numeroCliente&&solicitudEstaAprobada(p)&&(esMaestro||p.comisionistaId===usuarioAuth?.uid))){try{const r=await numeracionPrestamos('asignar',{prestamoId:p.id});setPrestamos(prev=>prev.map(x=>r.asignados?.[x.id]?{...x,numeroCliente:r.asignados[x.id]}:x.id===p.id&&r.numero?{...x,numeroCliente:r.numero}:x))}catch{break}}

      const nuevoEstado = await recalcularEstadoCliente(
        clienteId,
        esMaestro ? undefined : usuarioAuth?.uid
      )
      if (nuevoEstado) {
        setCliente((prev) => (prev ? { ...prev, estado: nuevoEstado } : prev))
      }
    } catch (err) {
      console.error('[DetalleCliente]', err)
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteId, esMaestro, usuarioAuth, solicitudOrigen])

  const [cronogramas,setCronogramas]=useState({})
  const [diaActual,setDiaActual]=useState(()=>diaFinanciero(new Date()))
  const idsPrestamos=prestamos.map(p=>p.id).sort().join(',')
  useEffect(()=>{
    const timer=setInterval(()=>setDiaActual(diaFinanciero(new Date())),60000)
    return ()=>clearInterval(timer)
  },[])
  useEffect(()=>{
    setCronogramas({})
    if(!idsPrestamos||!usuarioAuth?.uid)return
    let activo=true
    const cancelar=idsPrestamos.split(',').map(id=>{
      const base=collection(db,'prestamos',id,'cuotas')
      return onSnapshot(esMaestro?query(base):query(base,where('comisionistaId','==',usuarioAuth.uid)),{includeMetadataChanges:true},snap=>{
        if(activo&&(!solicitudOrigen||!snap.metadata.fromCache))setCronogramas(prev=>({...prev,[id]:{rutaConfirmada:true,fromCache:snap.metadata.fromCache||snap.metadata.hasPendingWrites,cuotas:snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>a.numero-b.numero)}}))
      },()=>{if(activo)setCronogramas(prev=>({...prev,[id]:{error:true}}))})
    })
    return ()=>{activo=false;cancelar.forEach(fn=>fn())}
  },[idsPrestamos,esMaestro,usuarioAuth?.uid,clienteId,solicitudOrigen])
  useEffect(()=>setPrestamoExpandido(null),[clienteId])

  // El acceso rápido solo abre el formulario después de verificar el préstamo y sus cuotas.
  useEffect(()=>{
    if(location.state?.accionCobros!=='recalendarizar'||cargando||!cliente||cliente.id!==clienteId||!prestamoSeleccionadoId)return
    const p=prestamos.find(x=>x.id===prestamoSeleccionadoId)
    const datos=cronogramas[prestamoSeleccionadoId]
    if(p&&!datos)return
    const primera=datos?.cuotas?.find(q=>q.estado===ESTADO_CUOTA.PENDIENTE)
    const permitido=p&&primera&&!datos.error&&!datos.cuotas.some(q=>q.recalendarizacionPendiente)&&[TIPO_CUOTA.SEMANAL,TIPO_CUOTA.QUINCENAL,TIPO_CUOTA.MENSUAL].includes(p.tipoCuota)&&Number(p.montoInteres)>0&&p.clienteId===clienteId&&p.comisionistaId===cliente.comisionistaId&&(esMaestro||cliente.comisionistaId===usuarioAuth?.uid)&&!p.renovado&&solicitudEstaAprobada(p)
    const {accionCobros,...resto}=location.state
    navigate({pathname:location.pathname,search:location.search},{replace:true,state:resto})
    if(permitido){
      const accion={accion:'recalendarizar',cuota:primera,prestamoId:p.id}
      if(esMaestro)setConfirmacionPendiente(accion)
      else setRecalendarizacionActiva(accion)
    }else setAvisoAccionCobros('Este préstamo no está disponible para recalendarizar en este momento.')
  },[location.state,location.pathname,location.search,cargando,cliente,clienteId,prestamoSeleccionadoId,prestamos,cronogramas,esMaestro,usuarioAuth?.uid,navigate])

  if (cargando) return <Cargando />

  if (!cliente) {
    return (
      <div className="flex min-h-screen items-center justify-center text-ink-soft">
        <div className="space-y-3 text-center"><p>Cliente no encontrado o no disponible.</p>{solicitudOrigen&&<button type="button" onClick={volverSolicitud} className="rounded-xl bg-brand px-4 py-3 text-white">Volver a solicitudes</button>}</div>
      </div>
    )
  }

  // Un comisionista SIEMPRE es dueño de los clientes que ve (las
  // Security Rules ya se lo garantizan). El Maestro, en cambio, ve
  // TODOS los clientes — pero solo debe tener los controles de
  // "comisionista" (nuevo prestamo, editar, cobrar) en los que registro
  // el mismo desde "Mi Cartera", no en los de otros comisionistas.
  const esPropietario = cliente.comisionistaId === usuarioAuth?.uid

  // El Maestro puede cobrar o recalendarizar cuotas de CUALQUIER
  // cliente (no solo los suyos), pero si el cliente no es suyo primero
  // debe reconfirmar su PIN (ver ConfirmarClaveMaestro.jsx) antes de
  // abrir el modal correspondiente.
  function handleAccionCuota(accion, cuota, prestamoId) {
    if (esPropietario && !(esMaestro&&location.state?.desdePrestamoCobros)) {
      if (accion === 'cobrar') setCuotaActiva({ cuota, prestamoId })
      else setRecalendarizacionActiva({ cuota, prestamoId })
    } else {
      setConfirmacionPendiente({ accion, cuota, prestamoId })
    }
  }

  const totalPrestado = prestamos.reduce((acc, p) => acc + (p.montoPrestado || 0), 0)
  // Regla de negocio: hasta MAX_PRESTAMOS_VIGENTES (2) prestamos
  // vigentes a la vez. Al llegar al maximo, o mientras haya uno
  // pendiente de aprobacion, no se puede registrar uno nuevo e
  // independiente — solo renovar o recalendarizar los que ya tiene.
  const prestamosVigentes = obtenerPrestamosVigentes(prestamos)
  const tienePendiente = prestamosVigentes.some(
    (p) => p.estadoSolicitud === ESTADO_SOLICITUD.PENDIENTE
  )
  const puedeAgregarNuevo = !tienePendiente && prestamosVigentes.length < MAX_PRESTAMOS_VIGENTES
  const prestamosOrdenados = [...prestamos].sort((a, b) => {
    const fa = a.creadoEn?.toDate ? a.creadoEn.toDate() : new Date(a.creadoEn || 0)
    const fb = b.creadoEn?.toDate ? b.creadoEn.toDate() : new Date(b.creadoEn || 0)
    return fb - fa
  })
  // Mismo criterio que la etiqueta "Cancelado" de la tarjeta: pagado por
  // completo, sin ser una solicitud pendiente/rechazada ni un prestamo
  // ya renovado (ese va aparte, marcado con opacidad, no como cancelado).
  const esCancelado = (p) => {
    const pagadas = p.cuotasPagadas || 0
    const total = p.totalCuotas || 0
    return (
      p.estadoSolicitud !== ESTADO_SOLICITUD.PENDIENTE &&
      p.estadoSolicitud !== ESTADO_SOLICITUD.RECHAZADO &&
      !p.renovado &&
      total > 0 &&
      pagadas === total
    )
  }
  const esRechazado = (p) => p.estadoSolicitud === ESTADO_SOLICITUD.RECHAZADO
  const prestamosRechazados = prestamosOrdenados.filter(esRechazado)
  const prestamosRenovados = prestamosOrdenados.filter(p=>!esRechazado(p)&&p.renovado)
  const prestamosCancelados = prestamosOrdenados.filter(p=>esCancelado(p)||(solicitudEstaAprobada(p)&&!p.renovado&&p.totalCuotas>0&&calcularResumenCuotas(p,cronogramas[p.id],diaActual)?.pagadas===Number(p.totalCuotas)))
  const prestamosPendientes=prestamosOrdenados.filter(p=>!esRechazado(p)&&!p.renovado&&!solicitudEstaAprobada(p))
  const prestamosActivos=prestamosOrdenados.filter(p=>solicitudEstaAprobada(p)&&!p.renovado&&!esRechazado(p)&&!prestamosCancelados.some(x=>x.id===p.id)).sort((a,b)=>{
    const prioridad=p=>{const r=calcularResumenCuotas(p,cronogramas[p.id],diaActual);return r?.nVencidas?4:r?.venceHoy?3:r?.revision>0?2:r?.proxima&&Date.parse(r.proxima)-Date.parse(diaActual)<=3*86400000?1:0}
    return prioridad(b)-prioridad(a)
  })
  const idsHistorial=new Set([...prestamosCancelados,...prestamosRenovados,...prestamosRechazados].map(p=>p.id))
  const prestamosHistoricos=prestamosOrdenados.filter(p=>idsHistorial.has(p.id))
  const vistaActual=vistaPrestamos==='pendientes'&&!prestamosPendientes.length?'activos':vistaPrestamos
  const categoriasHistorial=[{id:'todos',nombre:'Todos',lista:prestamosHistoricos},{id:'cancelados',nombre:'Cancelados',lista:prestamosCancelados},{id:'renovados',nombre:'Renovados',lista:prestamosRenovados},{id:'rechazados',nombre:'Rechazados',lista:prestamosRechazados}]
  const historialFiltrado=(categoriasHistorial.find(x=>x.id===filtroHistorial)?.lista||prestamosHistoricos).filter(p=>!buscarHistorial.trim()||(p.numeroCliente!=null&&String(p.numeroCliente).padStart(3,'0').includes(buscarHistorial.trim())))
  const prestamosVisibles=vistaActual==='historial'?historialFiltrado:vistaActual==='pendientes'?prestamosPendientes:prestamosActivos
  const prestamoSeleccionado=prestamos.find(p=>p.id===prestamoSeleccionadoId)
  const tabsPrestamos=[{id:'activos',nombre:'Activos',cantidad:prestamosActivos.length},...(prestamosPendientes.length?[{id:'pendientes',nombre:'Por aprobar',cantidad:prestamosPendientes.length}]:[]),{id:'historial',nombre:'Historial',cantidad:prestamosHistoricos.length}]
  function cambiarVista(id){setPrestamoExpandido(null);setVistaPrestamos(id);setFiltroHistorial('todos');setBuscarHistorial('')}

  return (
    <div className="min-h-screen bg-paper pb-28">
      <CabeceraCompacta titulo={prestamoSeleccionadoId?'Préstamo':pantallaPrestamos?'Préstamos':pantallaHistorial?(solicitudOrigen?'Evaluar cliente':'Historial de pagos'):'Cliente'} etiquetaVolver={prestamoSeleccionadoId?(location.state?.desdePrestamoVinculado?'Volver al préstamo':location.state?.desdePrestamoCobros?'Volver a cobranza':'Volver a préstamos'):solicitudOrigen?'Volver a solicitudes':(pantallaPrestamos||pantallaHistorial)?'Volver a la ficha':'Volver a clientes'} onVolver={() => {
          if(prestamoSeleccionadoId){volverListaPrestamos();return}
          if(solicitudOrigen){volverSolicitud();return}
          if(pantallaPrestamos||pantallaHistorial){volverFicha();return}
          if(location.state?.desdeCobrosDia){navigate(location.state.rutaCobros==='/cobranza-rapida'?'/cobranza-rapida':esMaestro?'/?vista=inicio':'/checklist-dia',{replace:true,state:{cobrosDia:location.state.cobrosDia}});window.scrollTo(0,0);return}
          if(esMaestro){navigate('/?vista=clientes',{replace:true});window.scrollTo(0,0);return}
          const vista='clientes'
          const params=new URLSearchParams({vista})
          if(typeof location.state?.volverBusqueda==='string' && location.state.volverBusqueda)params.set('q',location.state.volverBusqueda)
          navigate({pathname:'/',search:'?'+params.toString()},{replace:true})
        }}/>
      <div className="contenido-adaptable mx-auto max-w-2xl p-4 space-y-4">
        {avisoAccionCobros&&<p role="alert" className="rounded-xl bg-gold-soft p-3 text-sm text-gold">{avisoAccionCobros}</p>}
        {!pantallaPrestamos && !pantallaHistorial && <>
        <section className="overflow-hidden rounded-3xl border border-line bg-surface shadow-sm">
          <div className="relative bg-gradient-to-br from-brand-dark via-brand to-[#0c261d] px-4 pb-14 pt-6 text-center">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-white/70">Cliente</p>
          </div>
          <div className="relative z-10 -mt-12 flex flex-col items-center px-4 pb-4 text-center">
            <FotoPerfilCliente key={clienteId} fotoUrl={cliente.fotoUrl} nombre={cliente.nombre} editable={esPropietario||esMaestro} onGuardar={async blob=>{
              const fotoUrl=blob?await subirFotoPerfilCliente(clienteId,blob):null
              await updateDoc(doc(db,'clientes',clienteId),{fotoUrl})
              setCliente(prev=>({...prev,fotoUrl}))
            }}/>
            <h1 className="mt-2 break-words text-xl font-extrabold text-ink">{cliente.nombre}</h1>
            {esMaestro && <ComisionistaAsignado key={cliente.comisionistaId || 'sin-asignar'} comisionistaId={cliente.comisionistaId} maestroId={usuarioAuth?.uid} />}
            <div className="mt-2"><EtiquetaEstadoCliente estado={cliente.estado} /></div>

          </div>
        </section>
        <AccesoPrestamos prestamos={prestamos} activos={prestamosActivos.length} cronogramas={cronogramas} hoy={diaActual} onAbrir={abrirPrestamos} onCobrar={!solicitudOrigen&&(esMaestro||esPropietario)?()=>{navigate({pathname:"/cobranza-rapida",search:"?cliente="+encodeURIComponent(clienteId)});window.scrollTo(0,0)}:null} opciones={{prestamosVerificados,clienteId,uid:usuarioAuth?.uid,esMaestro}}/>
        <button type="button" onClick={abrirHistorialPagos} className="flex w-full items-center gap-3 rounded-2xl border border-brand/20 bg-surface p-4 text-left shadow-sm"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-7 w-7 shrink-0 text-brand"><path d="M3 3v18h18M7 17v-5m5 5V7m5 10V4"/></svg><span className="min-w-0 flex-1"><span className="block font-extrabold text-brand">Historial de pagos</span><span className="block text-xs text-ink-soft">Consultar comportamiento histórico</span></span><span className="text-brand">›</span></button>
        <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-ink-soft">Contacto</h2>
          {cliente.telefono ? <>
            <p className="money mb-3 text-lg font-bold text-ink">📱 {cliente.telefono}</p>
            <div className="grid grid-cols-2 gap-2">
              {construirLinkWhatsapp(cliente.telefono) && <a href={construirLinkWhatsapp(cliente.telefono)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-success py-3 text-center text-sm font-bold text-white"><WhatsappIcon className="h-4 w-4" /> WhatsApp</a>}
              <a href={'tel:' + String(cliente.telefono).replace(/[^\d+]/g, '')} className="rounded-xl border border-line bg-paper py-3 text-center text-sm font-bold text-ink">📞 Llamar</a>
            </div>
          </> : <p className="text-sm text-ink-soft">Sin celular registrado.</p>}
        </section>

        <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-ink-soft">Datos personales</h2>
            {(esPropietario || esMaestro) && <button type="button" onClick={() => setModalEditarCliente(true)} className="rounded-lg border border-line bg-paper px-3 py-1.5 text-xs font-semibold text-ink">✏️ Editar datos</button>}
          </div>
          <div className="divide-y divide-line text-sm">
            <Dato label="DNI" valor={cliente.dni || '—'} />
            {cliente.direccion && <Dato label="Dirección" valor={cliente.direccion} />}

          </div>
        </section>

        <DocumentosCliente key={clienteId} cliente={cliente} editable={esPropietario || esMaestro} onGuardado={urls => setCliente(prev => ({...prev,...urls}))} />

        </>}
        {pantallaHistorial&&<><HistorialPagos cliente={cliente} prestamos={prestamos} cronogramas={cronogramas} hoy={diaActual}/>{solicitudOrigen&&<div className="grid grid-cols-2 gap-2"><button type="button" onClick={abrirPrestamos} className="rounded-xl border border-brand/30 bg-brand-soft p-3 text-sm font-bold text-brand">Ver préstamos</button><button type="button" onClick={volverFicha} className="rounded-xl border border-brand/30 bg-surface p-3 text-sm font-bold text-brand">Ficha y documentos</button></div>}{solicitudOrigen&&<button type="button" onClick={volverSolicitud} className="w-full rounded-xl bg-brand p-3 font-bold text-white">Volver a la solicitud</button>}</>}
        {pantallaPrestamos && !prestamoSeleccionadoId && <>
          <header className="rounded-2xl border border-line bg-surface p-4 shadow-sm flex items-center gap-3">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-soft font-bold text-brand">{(cliente.nombre||'?').trim().charAt(0).toUpperCase()}{cliente.fotoUrl&&<img src={cliente.fotoUrl} alt="" className="absolute inset-0 h-full w-full object-cover" onError={e=>{e.currentTarget.style.display='none'}}/>}</div>
            <div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-widest text-brand">Cartera del cliente</p><h1 className="text-xl font-extrabold text-ink">Préstamos</h1><p className="break-words text-sm text-ink-soft">{cliente.nombre}</p></div>
          </header>
        <section className="space-y-4">
        <ResumenFinanciero prestamos={prestamosActivos.filter(solicitudEstaAprobada)} cronogramas={cronogramas} hoy={diaActual}/>
        {/* Cabecera de préstamos */}
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">Préstamos ({prestamos.length})</h2>

        </div>

        {esPropietario && prestamosVigentes.length > 0 && (
          <p className="text-xs text-ink-soft -mt-2">
            {tienePendiente
              ? 'Tiene una solicitud pendiente de aprobacion. No se puede registrar otro prestamo.'
              : prestamosVigentes.length >= MAX_PRESTAMOS_VIGENTES
              ? `Ya tiene ${MAX_PRESTAMOS_VIGENTES} prestamos activos (el maximo). Solo puede renovar o recalendarizar los que ya tiene.`
              : prestamosVigentes.some(debeOfrecerRenovacion)
              ? 'Ya tiene un prestamo activo. Puede registrar otro nuevo, o renovar el actual (ver abajo).'
              : 'Ya tiene un prestamo activo. Puede registrar otro nuevo, o renovarlo cuando pague la primera cuota.'}
          </p>
        )}

        {prestamos.length === 0 && (
          <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-ink-soft">
            Este cliente aun no tiene prestamos registrados.
          </div>
        )}

        <div className="flex gap-1 rounded-xl border border-line bg-surface p-1" aria-label="Categorías de préstamos">
          {tabsPrestamos.map(t=><button key={t.id} type="button" aria-pressed={vistaActual===t.id} onClick={()=>cambiarVista(t.id)} className={'min-w-0 flex-1 rounded-lg px-1 py-2.5 text-xs font-bold sm:text-sm '+(vistaActual===t.id?'bg-brand text-white':'text-ink-soft')}><span className="block">{t.nombre}</span><span className="block text-xs opacity-80">{t.cantidad}</span></button>)}
        </div>
        {vistaActual==='historial'&&<section className="space-y-3 rounded-2xl border border-line bg-surface p-3">
          <div><h3 className="font-bold text-ink">Historial de préstamos</h3><p className="text-xs text-ink-soft">Consulta operaciones anteriores y solicitudes rechazadas.</p></div>
          <div className="grid grid-cols-3 gap-2">{categoriasHistorial.slice(1).map((t,i)=><button key={t.id} type="button" aria-pressed={filtroHistorial===t.id} onClick={()=>{setHistorialDesplegado(false);setFiltroHistorial(filtroHistorial===t.id?'todos':t.id);setPrestamoExpandido(null)}} className={'rounded-xl border px-1 py-3 text-center '+(filtroHistorial===t.id?'border-brand bg-brand-soft':'border-line bg-paper')}><span className={'block text-lg font-extrabold '+['text-success','text-brand','text-danger'][i]}>{t.lista.length}</span><span className="text-[11px] font-semibold">{t.nombre}</span></button>)}</div>
          <BuscadorDestacado titulo="Buscar préstamo" inputMode="numeric" value={buscarHistorial} onChange={e=>{setHistorialDesplegado(false);setBuscarHistorial(e.target.value.replace(/\D/g,''));setPrestamoExpandido(null)}} onClear={()=>{setHistorialDesplegado(false);setBuscarHistorial('');setPrestamoExpandido(null)}} placeholder="Número de préstamo, ej. 003"/>
          <div className="flex items-center justify-between text-xs text-ink-soft"><span>{prestamosVisibles.length} resultado(s)</span>{filtroHistorial!=='todos'&&<button type="button" className="font-bold text-brand" onClick={()=>{setHistorialDesplegado(false);setFiltroHistorial('todos');setPrestamoExpandido(null)}}>Ver todo el historial</button>}</div>
        </section>}
        {vistaActual==='pendientes'&&<p className="rounded-xl bg-gold-soft p-3 text-xs text-gold">Estas solicitudes todavía no están aprobadas y no se incluyen en el saldo activo.</p>}
        {vistaActual==='activos'&&<div className="flex justify-between"><h3 className="text-sm font-bold">Préstamos vigentes</h3><span className="text-xs text-ink-soft">Vencidos primero</span></div>}
        {prestamosVisibles.length===0&&<p className="rounded-xl border border-dashed border-line p-4 text-center text-sm text-ink-soft">{vistaActual==='historial'?'No hay préstamos que coincidan.':vistaActual==='pendientes'?'No hay solicitudes por aprobar.':'No hay préstamos activos.'}</p>}
        <ul className="space-y-3">
          {(vistaActual==='historial'&&!historialDesplegado?prestamosVisibles.slice(0,1):prestamosVisibles).map(p=><li key={p.id}><button type="button" onClick={()=>abrirPrestamoIndividual(p.id)} className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-4 text-left shadow-sm active:bg-paper"><span className="min-w-0"><span className="block text-lg font-extrabold text-brand">Préstamo {numeroVisible(p)}</span>{(p.renovado||p.prestamoOrigenId)&&<span className="block text-xs font-semibold text-ink-soft">{p.renovado?'Renovado · historial':'Procede de renovación'}</span>}</span><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5 shrink-0 text-brand"><path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round"/></svg></button></li>)}
        </ul>
        {vistaActual==='historial'&&prestamosVisibles.length>1&&<button type="button" aria-expanded={historialDesplegado} onClick={()=>{setHistorialDesplegado(v=>!v);setPrestamoExpandido(null)}} className="flex w-full items-center justify-center gap-2 rounded-xl border border-brand/30 bg-brand-soft p-3 text-sm font-bold text-brand">{historialDesplegado?'Mostrar solo el último préstamo ↑':'Ver '+(prestamosVisibles.length-1)+' préstamos más ↓'}</button>}
        </section>
        </>}
        {pantallaPrestamos&&prestamoSeleccionadoId&&<section className="space-y-3"><header className="rounded-xl bg-brand p-4 text-white"><p className="text-xs uppercase tracking-wider text-white/80">Detalle del préstamo</p><h1 className="text-lg font-extrabold break-words">{cliente.nombre}</h1></header>{prestamoSeleccionado?<ul className="space-y-3">          {[prestamoSeleccionado].map(p => {
            const pagadas = p.cuotasPagadas || 0
            const total = p.totalCuotas || 0
            const infoRenovacion=detalleRenovacion(p,prestamos,cronogramas[p.id])
            const expandido = true
            // Cada tarjeta alterna de color para que se note donde termina
            // un prestamo y empieza el siguiente (antes todos eran blancos
            // y el boton "Editar solicitud" parecia flotar entre dos).
            const puedeEditar =
              !idsHistorial.has(p.id) && esPropietario &&
              (esMaestro
                ? !p.renovado && !(p.cuotasPagadas > 0)
                : p.estadoSolicitud === ESTADO_SOLICITUD.PENDIENTE)
            const puedeRenovar = prestamosActivos.some(x=>x.id===p.id) && esPropietario && debeOfrecerRenovacion(p)

            return (
              <li key={p.id}>
                <div
                  className={`rounded-2xl border overflow-hidden transition-all ${
                    expandido ? 'border-brand/30 ring-1 ring-brand/10' : 'border-line'
                  } bg-surface`}
                >
                  {/* Header del préstamo: toca para expandir/colapsar */}
                  <div className="p-4"><CabeceraFinanciera prestamo={p} prestamos={prestamos} datos={cronogramas[p.id]} hoy={diaActual} expandido={true} onAbrirVinculado={id=>abrirPrestamoIndividual(id,true)}/></div>

                  <div className="space-y-3 px-4 pb-4">
                    {(() => {const datos=cronogramas[p.id];const primera=datos?.cuotas?.find(q=>q.estado===ESTADO_CUOTA.PENDIENTE);const permitido=primera&&!datos?.error&&!datos.cuotas.some(q=>q.recalendarizacionPendiente)&&[TIPO_CUOTA.SEMANAL,TIPO_CUOTA.QUINCENAL,TIPO_CUOTA.MENSUAL].includes(p.tipoCuota)&&Number(p.montoInteres)>0&&p.comisionistaId===cliente.comisionistaId&&(esPropietario||esMaestro)&&!p.renovado&&solicitudEstaAprobada(p);return permitido?<><h3 className="text-sm font-extrabold text-ink">Gestionar préstamo</h3><button type="button" onClick={()=>handleAccionCuota('recalendarizar',primera,p.id)} className="flex w-full items-center gap-3 rounded-xl bg-brand p-4 text-left text-white shadow-sm"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-7 w-7 shrink-0"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-9 3v4l3 1" strokeLinecap="round"/></svg><span className="min-w-0 flex-1"><span className="block text-base font-extrabold">Recalendarizar préstamo</span><span className="block text-xs text-white/80">Pago de interés: {moneda(Number(p.montoInteres||0))}</span></span><span aria-hidden="true">›</span></button></>:null})()}
                                      {expandido && (puedeEditar || puedeRenovar) && (
                    <div className="space-y-2">
                      {puedeEditar && (
                        <BotonEditarPrestamo
                          prestamo={p}
                          esMaestro={esMaestro}
                          onEditar={(prestamoId) => setModalPrestamo({ modo: 'editar', prestamoId })}
                        />
                      )}
                      {puedeRenovar && (
                        <BotonOfrecerRenovacion
                          prestamo={p}
                          onRenovar={(prestamoOrigenId) =>
                            setModalPrestamo({ modo: 'renovar', prestamoOrigenId })
                          }
                        />
                      )}
                    </div>
                  )}
                  </div>
                  {p.renovado?<details key={p.id} className="border-t border-line">
                    <summary className="cursor-pointer px-4 py-3 text-sm font-extrabold text-brand">Ver cronograma histórico</summary>
                    <CuotasInline prestamo={p} datos={cronogramas[p.id]} hoy={diaActual} esMaestro={esMaestro} esPropietario={esPropietario} renovacionConfirmada={infoRenovacion.confirmada} trasladoVerificado={infoRenovacion.numeroTrasladadas!==null} onCobrar={()=>{}}/>
                  </details>:<>
                    <h3 className="border-t border-line px-4 pt-4 text-base font-extrabold uppercase text-brand">Cronograma de pagos</h3>
                    <CuotasInline prestamo={p} datos={cronogramas[p.id]} hoy={diaActual} esMaestro={esMaestro} esPropietario={esPropietario} onCobrar={cuota=>handleAccionCuota('cobrar',cuota,p.id)}/>
                  </>}


                </div>
              </li>
            )
          })}
</ul>:<p className="rounded-xl border border-line bg-surface p-4">Préstamo no encontrado.</p>}</section>}
      </div>

      {!pantallaHistorial && !prestamoSeleccionadoId && esPropietario && puedeAgregarNuevo && !modalPrestamo && !modalEditarCliente && !cuotaActiva && !recalendarizacionActiva && !confirmacionPendiente && (
        <button type="button" onClick={() => setModalPrestamo({ modo: 'nuevo' })}
          className="fixed z-35 inline-flex items-center gap-2 rounded-full border border-white/20 bg-brand px-5 py-3.5 text-sm font-bold text-white shadow-xl shadow-black/20 hover:bg-brand-dark active:scale-95"
          style={{right:'max(16px, env(safe-area-inset-right))',bottom:'calc(12px + env(safe-area-inset-bottom))'}}
          aria-label="Registrar nuevo préstamo para este cliente">
          <span aria-hidden="true" className="text-xl leading-none">+</span> Nuevo préstamo
        </button>
      )}

      {cuotaActiva && (
        <ModalCobro
          cuota={cuotaActiva.cuota}
          prestamoId={cuotaActiva.prestamoId}
          // El cobro siempre queda a nombre del comisionista DUEÑO del
          // cliente (aunque quien lo registre sea el Maestro cubriendolo)
          // — asi la comision y la visibilidad de sus propias cuotas no
          // se le rompen al comisionista original. Para sus propios
          // clientes esto es lo mismo que usuarioAuth.uid de todos modos.
          comisionistaId={cliente.comisionistaId}
          clienteId={clienteId}
          onCerrar={() => setCuotaActiva(null)}
        />
      )}

      {recalendarizacionActiva && (
        <ModalRecalendarizar
          prestamo={prestamos.find((p) => p.id === recalendarizacionActiva.prestamoId)}
          prestamoId={recalendarizacionActiva.prestamoId}
          cuota={recalendarizacionActiva.cuota}
          cuotasPendientes={cronogramas[recalendarizacionActiva.prestamoId]?.cuotas?.filter(q=>q.estado===ESTADO_CUOTA.PENDIENTE).length}
          comisionistaId={cliente.comisionistaId}
          clienteId={clienteId}
          onCerrar={() => setRecalendarizacionActiva(null)}
        />
      )}

      {confirmacionPendiente && (
        <ConfirmarClaveMaestro
          onConfirmar={() => {
            if (confirmacionPendiente.accion === 'cobrar') {
              setCuotaActiva(confirmacionPendiente)
            } else {
              setRecalendarizacionActiva(confirmacionPendiente)
            }
            setConfirmacionPendiente(null)
          }}
          onCancelar={() => setConfirmacionPendiente(null)}
        />
      )}

      {modalPrestamo && (
        <RegistroPrestamo
          clienteId={clienteId}
          prestamoId={modalPrestamo.modo === 'editar' ? modalPrestamo.prestamoId : undefined}
          prestamoOrigenId={modalPrestamo.modo === 'renovar' ? modalPrestamo.prestamoOrigenId : undefined}
          onCerrar={() => setModalPrestamo(null)}
          onGuardado={() => {
            setModalPrestamo(null)
            cargar()
          }}
        />
      )}

      {modalEditarCliente && (
        <EditarCliente
          clienteId={clienteId}
          onCerrar={() => setModalEditarCliente(false)}
          onGuardado={() => {
            setModalEditarCliente(false)
            cargar()
          }}
        />
      )}
    </div>
  )
}

// Cuotas en tiempo real dentro de la tarjeta del préstamo
function CuotasInline({ prestamo, datos, hoy, esMaestro, esPropietario, onCobrar, renovacionConfirmada=false, trasladoVerificado=false }) {
  const cuotas=datos?.cuotas||[]
  const cargando=!datos
  const error=datos?.error?'No se pudieron cargar las cuotas.':null
  if (cargando) {
    return (
      <div className="border-t border-line px-4 py-3 text-sm text-ink-soft">
        Cargando cuotas...
      </div>
    )
  }

  if (error) {
    return (
      <div className="border-t border-line px-4 py-3 text-sm text-danger">{error}</div>
    )
  }

  return (
    <div className="border-t border-line">
      {/* Alertas del estado del préstamo */}
      {prestamo.estadoSolicitud === ESTADO_SOLICITUD.PENDIENTE && (
        <div className="mx-4 mt-3 rounded-xl border border-gold/30 bg-gold-soft px-3 py-2">
          <p className="text-xs font-semibold text-gold">
            ⏳ Pendiente de aprobacion del maestro
          </p>
        </div>
      )}
      {prestamo.estadoSolicitud === ESTADO_SOLICITUD.RECHAZADO && (
        <div className="mx-4 mt-3 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2">
          <p className="text-xs font-semibold text-danger">✕ Credito rechazado</p>
          {prestamo.motivoRechazoCredito && (
            <p className="mt-0.5 text-xs text-danger/80">
              Motivo: {prestamo.motivoRechazoCredito}
            </p>
          )}
        </div>
      )}
      {prestamo.renovado && (
        <div className="mx-4 mt-3 rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-xs font-semibold text-ink-soft">
            {renovacionConfirmada?'Cronograma histórico. No se cobran cuotas desde este préstamo.':'Renovación sin confirmar. Revisar el préstamo vinculado.'}
          </p>
        </div>
      )}

      <ul className="space-y-1.5 p-4 pt-3">
        {(() => {
          // Solo tiene sentido recalendarizar la cuota pendiente mas
          // antigua (la "actual") — y solo si el tipo de cuota admite
          // correrse un periodo (no aplica a fecha_especifica, que es
          // pago unico).

          return cuotas.map((cuota) => {
          const pagada = cuota.estado === ESTADO_CUOTA.PAGADO
          const porVerificar = cuota.estado === ESTADO_CUOTA.POR_VERIFICAR
          const esPendiente = cuota.estado === ESTADO_CUOTA.PENDIENTE
          const fechaVenc = cuota.fechaVencimiento?.toDate
            ? cuota.fechaVencimiento.toDate()
            : new Date(cuota.fechaVencimiento)
          // Si ya tiene un abono parcial, no cuenta como vencida/morosa
          // aunque la fecha haya pasado — solo le falta la diferencia
          // (ver clienteEstadoService.js y ModalCobro.jsx).
          const tieneAbono = esPendiente && cuota.montoPagado > 0
          const fechaDia=diaFinanciero(cuota.fechaVencimiento)
          const vencida = !prestamo.renovado && esPendiente && fechaDia && fechaDia < hoy
          const venceHoy = !prestamo.renovado && esPendiente && fechaDia === hoy
          // Mientras esta "por_verificar", lo que corresponde mostrar es
          // el abono que efectivamente se registro ahora (puede ser
          // parcial), no el monto completo de la cuota.
          const montoMostrar = tieneAbono
            ? cuota.monto - cuota.montoPagado
            : porVerificar
            ? cuota.montoAbono ?? cuota.monto
            : cuota.monto

          return (
            <li
              key={cuota.id}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-3 ${
                pagada
                  ? 'bg-success-soft'
                  : porVerificar
                  ? 'bg-gold-soft'
                  : vencida
                  ? 'bg-danger-soft'
                  : tieneAbono
                  ? 'bg-brand-soft'
                  : 'bg-paper'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1 basis-3/5">
                <div
                  className={`shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                    pagada
                      ? 'bg-success text-white'
                      : porVerificar
                      ? 'bg-gold text-white'
                      : vencida
                      ? 'bg-danger text-white'
                      : 'bg-line text-ink-soft'
                  }`}
                >
                  {pagada ? '✓' : porVerificar ? '⏳' : cuota.numero}
                </div>
                <div className="min-w-0">
                  <p
                    className={`text-xs font-medium ${
                      pagada
                        ? 'text-success'
                        : porVerificar
                        ? 'text-gold'
                        : vencida
                        ? 'text-danger'
                        : 'text-ink'
                    }`}
                  >
                    Cuota {cuota.numero} · {formatFecha(fechaVenc)}
                    {pagada && <span className="ml-1 font-bold">· PAGADA</span>}
                    {prestamo.renovado&&esPendiente&&<span className="ml-1 font-bold text-ink-soft">· {trasladoVerificado?"TRASLADADA":"HISTÓRICA"}</span>}
                    {venceHoy && <span className="ml-1 font-bold text-gold">· VENCE HOY</span>}
                    {vencida && <span className="ml-1 font-bold">· VENCIDA</span>}
                    {porVerificar && <span className="ml-1">· EN REVISION</span>}
                    {cuota.recalendarizada && (
                      <span className="ml-1 text-ink-soft">· ↻ PUESTA AL DIA</span>
                    )}
                    {cuota.recalendarizacionPendiente && (
                      <span className="ml-1 text-gold">· 🕐 RECALENDARIZACION EN REVISION</span>
                    )}
                  </p>
                  {tieneAbono && (
                    <p className="text-xs text-brand">
                      Abonado S/ {formatMonto(cuota.montoPagado)}
                    </p>
                  )}
                  {(pagada || porVerificar) &&
                    cuota.metodoPago === METODO_PAGO.YAPE &&
                    cuota.codigoYape && (
                      <p className="font-mono text-xs opacity-60 truncate">
                        Yape: {cuota.codigoYape}
                      </p>
                    )}
                  {(pagada || porVerificar) &&
                    cuota.metodoPago === METODO_PAGO.EFECTIVO && (
                      <p className="text-xs opacity-60">Efectivo</p>
                    )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 w-full">
                <span className="money text-sm font-semibold text-ink">
                  S/ {formatMonto(montoMostrar)}
                </span>
                {esPendiente &&
                  !cuota.recalendarizacionPendiente &&
                  (esPropietario || esMaestro) &&
                  !prestamo.renovado &&
                  solicitudEstaAprobada(prestamo) && (
                    <button
                      onClick={() => onCobrar(cuota)}
                      className={`rounded-lg px-2 py-1.5 text-xs font-semibold text-white active:scale-95 transition-transform ${
                        vencida ? 'bg-danger' : 'bg-brand'
                      }`}
                    >
                      Cobrar cuota
                    </button>
                  )}

              </div>
            </li>
          )
          })
        })()}
      </ul>
    </div>
  )
}

function Dato({ label, valor }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <span className="text-sm text-ink-soft">{label}</span>
      <span className="min-w-0 break-words text-right text-sm font-bold text-ink">{valor}</span>
    </div>
  )
}

function Cargando() {
  return (
    <div className="flex min-h-screen items-center justify-center text-ink-soft">
      Cargando...
    </div>
  )
}

function formatFecha(fecha) {
  if (!fecha) return '—'
  return new Date(fecha).toLocaleDateString('es-PE', {
    day: '2-digit', month: 'short', year: 'numeric',
  })
}

// Sin decimales cuando son .00 (ej. "310" en vez de "310.00") — en la
// fila de cada cuota el monto compite por espacio con la fecha y los
// botones de accion, y los ".00" no aportan nada la mayoria de las veces.
function formatMonto(monto) {
  const valor = monto || 0
  return valor % 1 === 0 ? valor.toFixed(0) : valor.toFixed(2)
}

 
// La galería se limita a la carpeta del cliente actual. No se modifican
// las reglas de acceso ni se eliminan archivos originales.
function DocumentosCliente({ cliente, editable, onGuardado }) {
  const [abierto, setAbierto] = useState(false)
  const [galeria, setGaleria] = useState([])
  const [pagina, setPagina] = useState(null)
  const [cargando, setCargando] = useState(false)
  const [errorGaleria, setErrorGaleria] = useState('')
  const [errorGuardar, setErrorGuardar] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [lado, setLado] = useState('frente')
  const [seleccion, setSeleccion] = useState(null)
  const [archivo, setArchivo] = useState(null)
  const [paraRecortar,setParaRecortar]=useState(null)
  const [preview, setPreview] = useState('')
  const [ver, setVer] = useState(null)
  const [aviso, setAviso] = useState('')
  const carpeta = 'clientes/' + cliente.id
  useEffect(() => {
    if (!archivo) { setPreview(''); return }
    const url = URL.createObjectURL(archivo)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [archivo])
  async function cargarGaleria(siguiente = false) {
    setCargando(true); setErrorGaleria('')
    if (!siguiente) { setGaleria([]); setPagina(null) }
    try {
      const result = await list(ref(storage, carpeta), {maxResults: 40, ...(siguiente && pagina ? {pageToken: pagina} : {})})
      const fotos = await Promise.all(result.items.filter(item => !item.name.startsWith('perfil_') && /\.(jpe?g|png|webp|gif|avif)$/i.test(item.name)).map(async item => {
        try { return {nombre:item.name, ruta:item.fullPath, url:await getDownloadURL(item)} }
        catch { return {nombre:item.name, ruta:item.fullPath, url:null} }
      }))
      setGaleria(prev => siguiente ? [...prev,...fotos] : fotos)
      setPagina(result.nextPageToken || null)
    } catch (e) {
      setErrorGaleria(e.code === 'storage/unauthorized' ? 'Firebase no autorizó la lectura de esta carpeta. Revisa los permisos de Storage.' : 'No se pudo cargar la galería. Intenta nuevamente.')
    } finally {setCargando(false)}
  }
  function abrir() {
    setAbierto(true);setLado('frente');setSeleccion(null);setArchivo(null);setErrorGuardar('');setAviso('')
    cargarGaleria()
  }
  async function guardar() {
    if (!editable || ocupado || (!seleccion && !archivo)) return
    setOcupado(true);setErrorGuardar('')
    try {
      let url
      if (archivo) {
        const blob = await comprimirImagen(archivo)
        const ext = blob.type === 'image/webp' ? 'webp' : 'jpg'
        const destino = ref(storage, carpeta + '/dni_' + lado + '_' + crypto.randomUUID() + '.' + ext)
        await uploadBytes(destino, blob, {contentType:blob.type})
        url = await getDownloadURL(destino)
      } else {
        if (!galeria.some(f => f.ruta === seleccion.ruta && f.url && f.ruta.startsWith(carpeta+'/'))) throw new Error('Imagen no válida')
        url = seleccion.url
      }
      const urls = lado === 'frente' ? {dniFrenteUrl:url} : {dniReversoUrl:url}
      await actualizarFotosDni(cliente.id, urls)
      onGuardado(urls)
      setSeleccion(null);setArchivo(null);setAviso('DNI '+lado+' actualizado correctamente.')
      if (archivo) await cargarGaleria()
    } catch {setErrorGuardar('No se pudo guardar el documento. Verifica los permisos e intenta nuevamente.')}
    finally {setOcupado(false)}
  }
  return <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm space-y-3">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-ink-soft">Documentos</h2>
      {editable && <button type="button" onClick={abrir} className="rounded-lg border border-line bg-paper px-3 py-1.5 text-xs font-semibold text-ink">✏️ Editar documentos</button>}
    </div>
    <div className="grid grid-cols-2 gap-3">
      {[['DNI frente',cliente.dniFrenteUrl],['DNI reverso',cliente.dniReversoUrl]].map(([nombre,url])=><div key={nombre} className="min-w-0"><p className="mb-1 text-xs font-semibold text-ink-soft">{nombre}</p>{url ? <button type="button" onClick={()=>setVer({nombre,url,lado:nombre==='DNI frente'?'frente':'reverso'})} className="block w-full"><img src={url} alt={nombre} loading="lazy" className="aspect-[4/3] w-full rounded-xl border border-line object-contain bg-paper"/></button> : <p className="rounded-xl border border-dashed border-line p-3 text-xs text-ink-soft">Sin imagen</p>}</div>)}
    </div>
    <button type="button" onClick={abrir} className="w-full rounded-xl border border-brand/30 bg-brand-soft py-3 text-sm font-bold text-brand">📂 Galería de Firebase</button>
    {abierto && <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 sm:items-center sm:p-4">
      <div role="dialog" aria-label="Documentos del cliente" className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-paper p-4 shadow-xl sm:rounded-3xl space-y-4">
        <div className="flex items-center justify-between"><h2 className="font-bold text-ink">{editable?'Editar documentos':'Galería de documentos'}</h2><button disabled={ocupado} type="button" onClick={()=>setAbierto(false)} className="rounded-lg border border-line px-3 py-1.5">Cerrar</button></div>
        {editable && <><div role="group" aria-label="Documento a actualizar" className="space-y-2">
          <p className="text-sm font-bold text-ink">1. ¿Qué documento quieres modificar?</p>
          <div className="grid grid-cols-2 gap-3">
            {[['frente','DNI frente',cliente.dniFrenteUrl],['reverso','DNI reverso',cliente.dniReversoUrl]].map(([id,nombre,url]) => <button key={id} type="button" disabled={ocupado} aria-pressed={lado===id} onClick={()=>{if(lado!==id){setLado(id);setSeleccion(null);setArchivo(null);setAviso('');setErrorGuardar('')}}} className={'relative min-w-0 rounded-2xl border-2 p-2 text-left transition-colors '+(lado===id?'border-brand bg-brand-soft ring-2 ring-brand/25':'border-line bg-surface')}>
              <span className="mb-2 flex items-center justify-between gap-1 text-sm font-bold text-ink">{nombre}<span aria-hidden="true" className={'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs '+(lado===id?'border-brand bg-brand text-white':'border-line bg-surface')}>{lado===id?'✓':''}</span></span>
              {url ? <img src={url} alt={'Documento actual: '+nombre} className="aspect-[4/3] w-full rounded-lg bg-paper object-contain"/> : <span className="flex aspect-[4/3] items-center justify-center rounded-lg border border-dashed border-line bg-paper text-xs text-ink-soft">Sin imagen</span>}
              <span className={'mt-2 block text-center text-xs font-semibold '+(lado===id?'text-brand':'text-ink-soft')}>{lado===id?'✓ En edición':'Toca para editar'}</span>
            </button>)}
          </div>
          <p role="status" className="rounded-lg bg-brand-soft px-3 py-2 text-sm font-semibold text-brand">Estás modificando: DNI {lado}</p>
        </div>
        <label className="block rounded-xl border border-line bg-surface p-3 text-sm font-semibold">Subir foto desde el celular<input key={lado} type="file" accept="image/*" disabled={ocupado} onChange={e=>{const file=e.target.files?.[0];if(file){setParaRecortar(file)}}} className="mt-2 block w-full text-xs"/></label></>}
        <div className="flex items-center justify-between"><h3 className="text-sm font-bold">2. Elige una foto de Firebase</h3><button type="button" disabled={cargando||ocupado} onClick={()=>{setSeleccion(null);cargarGaleria()}} className="text-xs font-semibold text-brand">Actualizar</button></div>
        {errorGaleria && <p role="alert" className="text-sm text-danger">{errorGaleria}</p>}
        {cargando && <p className="text-sm text-ink-soft">Cargando fotos…</p>}
        {!cargando && !errorGaleria && !galeria.length && <p className="text-sm text-ink-soft">No se encontraron imágenes en esta carpeta.</p>}
        <div className="grid grid-cols-2 gap-2">{galeria.map(f=><div key={f.ruta} className={'min-w-0 rounded-xl border bg-surface p-2 '+(seleccion?.ruta===f.ruta?'border-brand ring-2 ring-brand/30 bg-brand-soft':'border-line')}>
          {f.url ? <button type="button" onClick={()=>setVer(f)} className="block w-full"><img loading="lazy" src={f.url} alt={f.nombre} className="aspect-[4/3] w-full rounded-lg bg-paper object-contain"/></button> : <p className="text-xs text-danger">Imagen no disponible</p>}
          <p className="my-1 break-all text-xs text-ink-soft">{f.nombre}</p>
          {editable && f.url && <button type="button" disabled={ocupado} onClick={()=>{setSeleccion(f);setArchivo(null);setAviso('')}} className="w-full rounded-lg border border-line py-2 text-xs font-semibold text-brand">{seleccion?.ruta===f.ruta?'✓ Elegida para '+lado:'Usar para '+lado}</button>}
        </div>)}</div>
        {pagina && <button type="button" disabled={cargando||ocupado} onClick={()=>cargarGaleria(true)} className="w-full rounded-xl border border-line p-2 text-sm">Cargar más fotos</button>}
        {(preview || seleccion) && <div className="rounded-xl border border-line bg-surface p-3"><p className="mb-2 text-sm font-semibold">Vista previa: DNI {lado}</p><img src={preview || seleccion?.url} alt="Imagen seleccionada" className="max-h-48 w-full object-contain"/></div>}
        {errorGuardar && <p role="alert" className="text-sm text-danger">{errorGuardar}</p>}
        {aviso && <p role="status" className="text-sm text-success">{aviso}</p>}
        {editable && <button type="button" disabled={ocupado||(!archivo&&!seleccion)} onClick={guardar} className="w-full rounded-xl bg-brand py-3 font-bold text-white disabled:opacity-50">{ocupado?'Guardando…':'Guardar DNI '+lado}</button>}
        <p className="text-xs text-ink-soft">Los archivos originales se conservan. La galería solo muestra la carpeta de este cliente.</p>
      </div>
    </div>}
    {paraRecortar&&<EditorFotosDocumento archivos={[paraRecortar]} onListo={fotos=>{setArchivo(fotos[0]);setSeleccion(null);setAviso('');setParaRecortar(null)}} onCancelar={()=>setParaRecortar(null)}/>}
    {ver && <VisorDocumento key={ver.url} documento={ver} clienteId={cliente.id} onCerrar={()=>setVer(null)}/>} 
  </section>
}


// Descarga local del documento ya visible para el usuario autenticado.
// No se crea otra copia en Firebase ni se comparte el enlace con terceros.
function VisorDocumento({documento,clienteId,onCerrar}){
  const {usuarioAuth}=useAuth()
  const [estado,setEstado]=useState('listo')
  const [error,setError]=useState('')
  const [archivoDescarga,setArchivoDescarga]=useState(null)
  useEffect(()=>()=>{if(archivoDescarga)URL.revokeObjectURL(archivoDescarga.url)},[archivoDescarga])
  async function descargar(){
    if(estado==='descargando')return
    setEstado('descargando')
    setError('')
    setArchivoDescarga(null)
    try{
      const token=await usuarioAuth?.getIdToken()
      if(!token)throw new Error('Inicia sesión nuevamente.')
      const response=await fetch('/api/descargar-documento',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({clienteId,lado:documento.lado,ruta:documento.lado?undefined:documento.ruta})})
      if(!response.ok){
        const info=await response.json().catch(()=>null)
        throw new Error(info?.error||'No se pudo descargar el documento.')
      }
      const blob=await response.blob()
      const extensiones={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/avif':'avif'}
      const ext=extensiones[blob.type.toLowerCase().split(';')[0]]
      if(!ext||!blob.size)throw new Error('Imagen no disponible')
      const base=documento.nombre.replace(/\.[a-z0-9]+$/i,'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,90)||'Documento'
      const url=URL.createObjectURL(blob)
      const nombre=base+'.'+ext
      setArchivoDescarga({url,nombre})
      const enlace=window.document.createElement('a')
      enlace.href=url;enlace.download=nombre
      window.document.body.appendChild(enlace)
      enlace.click()
      enlace.remove()
      setEstado('solicitada')
    }catch(e){setError(e.message||'No se pudo descargar el documento.');setEstado('error')}
  }
  return <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-3 overflow-y-auto bg-black/90 p-4" role="dialog" aria-modal="true" aria-label={documento.nombre}>
    <div className="flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 text-white"><span className="min-w-0 break-words text-sm font-bold">{documento.nombre}</span><button type="button" onClick={onCerrar} className="rounded-lg bg-white px-4 py-2 text-sm text-black">Cerrar ✕</button></div>
    <img src={documento.url} alt={documento.nombre} className="max-h-[65dvh] max-w-full object-contain"/>
    <div className="w-full max-w-sm space-y-2">
      <button type="button" onClick={descargar} disabled={estado==='descargando'} className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-3 py-3 font-bold text-white disabled:opacity-60"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" strokeLinecap="round" strokeLinejoin="round"/></svg>{estado==='descargando'?'Preparando descarga…':'Guardar imagen'}</button>
      {estado==='solicitada'&&archivoDescarga&&<div role="status" className="space-y-2 text-center text-xs text-white"><p>Imagen preparada. Revisa Descargas de tu dispositivo.</p><a href={archivoDescarga.url} download={archivoDescarga.nombre} className="block rounded-lg border border-white/50 px-3 py-2 font-semibold">Descargar nuevamente</a></div>}
      {estado==='error'&&<div role="alert" className="space-y-2 rounded-lg bg-white p-3 text-sm text-black"><p className="font-semibold">{error}</p><p className="text-xs">Puedes reintentar o abrir la imagen y guardarla desde el navegador.</p><a href={documento.url} target="_blank" rel="noopener noreferrer" className="block rounded-lg bg-brand px-3 py-2 text-center font-bold text-white">Abrir imagen</a></div>}
    </div>
  </div>
}


// Identificación de la cartera actual, visible únicamente en el Maestro.
function ComisionistaAsignado({ comisionistaId, maestroId }) {
  const [perfil, setPerfil] = useState(null)
  const [estado, setEstado] = useState('cargando')
  useEffect(() => {
    if (!comisionistaId || comisionistaId === maestroId) return
    return onSnapshot(doc(db, 'usuarios', comisionistaId), snap => {
      const datos = snap.exists() ? snap.data() : null
      setPerfil(datos?.role === 'collector' ? {nombre: datos.nombre, activo: datos.activo} : null)
      setEstado('listo')
    }, () => { setPerfil(null); setEstado('error') })
  }, [comisionistaId, maestroId])
  return <div className="mt-3 w-full max-w-sm rounded-xl border border-brand/20 bg-brand-soft px-3 py-2.5">
    <p className="text-[10px] font-bold uppercase tracking-widest text-brand">Comisionista asignado</p>
    {!comisionistaId ? <p className="mt-1 text-sm font-semibold text-ink">Sin asignar</p>
      : comisionistaId === maestroId ? <p className="mt-1 text-sm font-semibold text-brand">Mi cartera (Maestro)</p>
      : estado === 'cargando' ? <p className="mt-1 text-sm text-ink-soft">Cargando…</p>
      : perfil ? <><Link to={'/comisionistas/'+comisionistaId} className="mt-1 block break-words text-sm font-bold text-brand underline decoration-dotted">{perfil.nombre || 'Comisionista sin nombre'} ›</Link>{perfil.activo === false && <p className="text-xs text-danger">Inactivo</p>}</>
      : <p className="mt-1 text-sm text-ink-soft">{estado === 'error' ? 'No se pudo consultar el comisionista' : 'Comisionista no encontrado'}</p>}
  </div>
}


function AlertaVencimientos({ prestamos, esMaestro, uid }) {
  const ids = prestamos.filter(p => solicitudEstaAprobada(p) && !p.renovado && !(p.totalCuotas > 0 && p.cuotasPagadas >= p.totalCuotas)).map(p=>p.id).sort().join(',')
  const [datos,setDatos] = useState({clave:'',cuotas:[],error:false})
  const [ahora,setAhora] = useState(()=>Date.now())
  const clave = ids+'|'+esMaestro+'|'+uid
  useEffect(()=>{
    const timer = setInterval(()=>setAhora(Date.now()),60000)
    return ()=>clearInterval(timer)
  },[])
  useEffect(()=>{
    if (!ids || !uid) return
    let vigente=true
    const lista=ids.split(',')
    const mapa=new Map()
    let fallo=false
    const cancelar=lista.map(id=>{
      const base=collection(db,'prestamos',id,'cuotas')
      return onSnapshot(esMaestro?query(base):query(base,where('comisionistaId','==',uid)),snap=>{
        if(!vigente||fallo)return
        mapa.set(id,snap.docs.map(d=>d.data()))
        if(mapa.size===lista.length)setDatos({clave,cuotas:[...mapa.values()].flat(),error:false})
      },()=>{
        fallo=true
        if(vigente)setDatos({clave,cuotas:[],error:true})
      })
    })
    return ()=>{vigente=false;cancelar.forEach(fn=>fn())}
  },[ids,esMaestro,uid,clave])
  if(!ids)return null
  if(datos.clave!==clave)return <p className="mt-2 text-xs text-ink-soft">Consultando vencimientos…</p>
  if(datos.error)return <p className="mt-2 text-xs text-danger">No se pudieron verificar las cuotas vencidas.</p>
  const vencidas=datos.cuotas.filter(c=>c.estado===ESTADO_CUOTA.PENDIENTE && !(c.montoPagado>0)).map(c=>({...c,fecha:c.fechaVencimiento?.toDate?c.fechaVencimiento.toDate():new Date(c.fechaVencimiento)})).filter(c=>Number.isFinite(c.fecha.getTime())&&c.fecha.getTime()<ahora).sort((a,b)=>a.fecha-b.fecha)
  if(!vencidas.length)return null
  const monto=vencidas.reduce((s,c)=>s+Math.max(0,Number(c.monto||0)),0)
  return <div role="status" className="mt-3 w-full rounded-2xl border-2 border-danger/40 bg-danger-soft px-4 py-3 text-left text-danger">
    <p className="text-xs font-extrabold uppercase tracking-wide">⚠ Atención · Cuotas vencidas</p>
    <p className="mt-1 text-lg font-extrabold">{vencidas.length} cuota{vencidas.length===1?' vencida':'s vencidas'}</p>
    <p className="money mt-1 text-xl font-extrabold">S/ {monto.toFixed(2)}</p>
    <p className="mt-1 text-xs font-semibold">Vencimiento más antiguo: {formatFecha(vencidas[0].fecha)}</p>
  </div>
}

const moneda=n=>new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(n)
const fechaCorta=v=>diaFinanciero(v)?.split('-').reverse().join('/')||'—'
function ResumenFinanciero({prestamos,cronogramas,hoy}){
  const datos=prestamos.map(p=>calcularResumenCuotas(p,cronogramas[p.id],hoy))
  const listo=datos.every(Boolean)
  const total=k=>datos.reduce((s,d)=>s+(d?.[k]||0),0)
  return <div className="space-y-2">
    <div className="rounded-2xl bg-brand p-4 text-white">
      <p className="text-xs font-bold uppercase tracking-widest text-white/80">Saldo pendiente de cobro</p>
      <p className="money mt-1 text-2xl font-extrabold">{listo?moneda(total('saldo')):'—'}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/20 pt-3">
        <div><p className="text-xs text-white/80">Préstamos activos</p><p className="text-lg font-bold">{prestamos.length}</p></div>
        <div><p className="text-xs text-white/80">Pagado confirmado (activos)</p><p className="money text-lg font-bold">{listo?moneda(total('pagado')):'—'}</p></div>
      </div>
      {listo&&total('revision')>0&&<p className="mt-3 text-xs text-white/90">Cobros por verificar: {moneda(total('revision'))}</p>}
      {!listo&&<p className="mt-2 text-xs text-white/80">Saldo no disponible hasta verificar todos los cronogramas.</p>}
    </div>
    {listo&&total('nVencidas')>0&&<div className="rounded-xl border border-danger/30 bg-danger-soft p-3 text-danger"><p className="text-xs font-bold">⚠ Cuotas vencidas · {total('nVencidas')}</p><p className="money text-xl font-extrabold">{moneda(total('vencido'))}</p></div>}
  </div>
}
export function CabeceraFinanciera({prestamo:p,prestamos,datos,hoy,expandido,onAbrirVinculado}){
  const info=detalleRenovacion(p,prestamos||[],datos)
  const r=calcularResumenCuotas(p,datos,hoy)
  const aprobado=solicitudEstaAprobada(p)
  const cancelado=p.totalCuotas>0&&(r?r.pagadas:p.cuotasPagadas)>=p.totalCuotas
  const estado=p.renovado?'Renovado':p.estadoSolicitud===ESTADO_SOLICITUD.RECHAZADO?'Rechazado':!aprobado?'Por aprobar':cancelado?'Cancelado':!r?'Sin verificar':r.nVencidas?'Vencido':r.venceHoy?'Vence hoy':r.revision>0?'Por verificar':r.proxima&&Date.parse(r.proxima)-Date.parse(hoy)<=3*86400000?'Próximo a vencer':'Al día'
  const estilo=['Vencido','Rechazado'].includes(estado)?'bg-danger-soft text-danger':['Por aprobar','Vence hoy','Por verificar'].includes(estado)?'bg-gold-soft text-gold':['Al día','Cancelado'].includes(estado)?'bg-success-soft text-success':['Renovado','Próximo a vencer'].includes(estado)?'bg-brand-soft text-brand':'bg-paper text-ink-soft'
  const pagadas=r?r.pagadas:Number(p.cuotasPagadas||0)
  const total=Number(p.totalCuotas||0)
  const progreso=total?Math.min(100,Math.round(pagadas/total*100)):0
  const vigente=aprobado&&!p.renovado
  const capital=Number(p.montoPrestado||0)
  const campo=(label,valor)=><div className="min-w-0"><p className="text-xs text-ink-soft">{label}</p><p className="mt-1 text-sm font-bold tabular-nums text-ink">{valor}</p></div>
  const importe=v=>importeRegistrado(v)===null?'No registrado':moneda(Number(v))
  const enlaceVinculado=(q,label)=>q&&onAbrirVinculado?<button type="button" onClick={()=>onAbrirVinculado(q.id)} className="mt-2 flex w-full items-center justify-between gap-2 rounded-xl bg-brand px-3 py-3 text-left text-sm font-bold text-white"><span>{label} {numeroVisible(q)}</span><span aria-hidden="true">›</span></button>:q?<p className="mt-2 text-xs font-bold text-brand">{label} {numeroVisible(q)}</p>:null
  if(p.renovado){
    const encabezado=info.confirmada?'Cerrado por renovación':info.estado==='pendiente'?'Renovación por aprobar':info.estado==='rechazada'?'Renovación rechazada':'Renovación sin verificar'
    return <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-lg font-extrabold text-brand">Préstamo {numeroVisible(p)}</span><span className="rounded-full bg-paper px-3 py-1 text-xs font-bold text-ink-soft">Historial</span></div>
      <div className="rounded-xl border border-gold/20 bg-gold-soft p-3 text-gold">
        <p className="text-sm font-extrabold uppercase">{encabezado}</p>
        <p className="mt-1 text-xs">{info.confirmada?'La deuda pendiente fue incorporada al préstamo '+numeroVisible(info.destino)+'. No es un crédito activo adicional.':'El préstamo está marcado como renovado, pero falta verificar el crédito que lo reemplaza.'}</p>
        {p.renovadoEn&&<p className="mt-1 text-xs">Fecha de renovación: {fechaCorta(p.renovadoEn)}</p>}
      </div>
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-paper p-3">
        {campo('Capital original',importe(p.montoPrestado))}
        {campo('Cuotas pagadas',info.pagadas===null?'Sin verificar':info.pagadas+' de '+total)}
        {campo('Saldo trasladado',info.confirmada?importe(info.saldoTrasladado):'Sin confirmar')}
        {campo(info.numeroTrasladadas!==null?'Cuotas trasladadas':'Cuotas pendientes históricas',info.numeroTrasladadas??info.pendientesHistoricas??'Sin verificar')}
      </div>
      {info.confirmada?<div className="flex items-center justify-between gap-2 rounded-xl bg-success-soft p-3 text-success"><span className="text-sm font-bold">Deuda activa en este préstamo</span><span className="money shrink-0 text-lg font-extrabold">{moneda(0)}</span></div>:<p role="status" className="rounded-lg bg-gold-soft p-2 text-xs text-gold">No se puede confirmar que la deuda haya sido trasladada.</p>}
      {r?.revision>0&&<p className="rounded-lg bg-gold-soft p-2 text-xs font-bold text-gold">Cobros anteriores por verificar: {moneda(r.revision)}</p>}
      {enlaceVinculado(info.destino,info.confirmada&&!info.destino.renovado?'Ver préstamo de renovación':'Ver préstamo vinculado')}
      {info.origen&&enlaceVinculado(info.origen,'Ver préstamo de origen')}
      <details className="rounded-xl border border-line p-3"><summary className="cursor-pointer text-sm font-bold text-brand">Ver condiciones originales</summary><div className="mt-3 grid grid-cols-2 gap-2">{campo('Interés original',importe(p.montoInteres))}{campo('Seguro original',importe(p.montoSeguro))}{campo('Fecha de inicio',fechaCorta(p.fechaInicio))}{campo('Total original',importeRegistrado(p.montoTotalAPagar)!==null?moneda(Number(p.montoTotalAPagar)+Number(p.montoSeguro||0)):'No registrado')}</div></details>
    </div>
  }
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="inline-flex flex-wrap items-baseline gap-x-2 rounded-lg border border-brand/20 bg-brand-soft px-3 py-2 text-brand"><span className="text-[11px] font-bold uppercase tracking-wide">Préstamo</span><span className="money text-xl font-extrabold">{numeroVisible(p)}</span></div>
      <span className={'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold '+estilo}><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current"/>{estado}</span>
    </div>
    {p.prestamoOrigenId&&<div className="rounded-xl border border-brand/20 bg-brand-soft p-3"><p className="text-sm font-extrabold text-brand">Préstamo por renovación {info.origen?'de '+numeroVisible(info.origen):''}</p>{info.origen?enlaceVinculado(info.origen,'Ver préstamo de origen'):<p className="mt-1 text-xs text-ink-soft">Préstamo de origen no disponible.</p>}</div>}
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
      <div><p className="text-xs font-semibold text-ink-soft">{p.prestamoOrigenId?"Nuevo capital consolidado":"Capital del préstamo"}</p><p className="money mt-1 text-2xl font-extrabold text-ink">{moneda(capital)}</p></div>
      <div className="text-xs text-ink-soft"><p className="font-semibold text-ink">{TIPO_CUOTA_LABELS[p.tipoCuota]||'Frecuencia no registrada'} · {total} cuotas</p><p className="mt-1">Inicio: {fechaCorta(p.fechaInicio)}</p><p>Interés pactado: {p.tasaInteres??'—'}%</p></div>
    </div>
    {vigente&&<>
      <div className="overflow-hidden rounded-xl border border-line">
        <div className={'p-3 sm:p-4 '+(r?.nVencidas?'bg-danger-soft':'bg-brand-soft')}>
          <p className={'text-xs font-bold '+(r?.nVencidas?'text-danger':'text-brand')}>Saldo pendiente de cobro</p>
          <p className={'money mt-1 text-2xl font-extrabold '+(r?.nVencidas?'text-danger':'text-brand')}>{r?moneda(r.saldo):'—'}</p>
          {!r&&<p className="mt-1 text-xs text-ink-soft">Pendiente de verificar cronograma</p>}
        </div>
        <div className="grid grid-cols-2 divide-x divide-line bg-surface">
          <div className="min-w-0 p-3"><p className="text-xs text-ink-soft">Pagado confirmado</p><p className="money mt-1 break-words text-lg font-bold text-success">{r?moneda(r.pagado):'—'}</p></div>
          <div className="min-w-0 p-3"><p className="text-xs text-ink-soft">Importe vencido</p><p className={'money mt-1 break-words text-lg font-bold '+(r?.nVencidas?'text-danger':'text-ink')}>{r?moneda(r.vencido):'—'}</p></div>
        </div>
        {r?.revision>0&&<div className="border-t border-line bg-gold-soft px-3 py-2 text-xs font-semibold text-gold">Cobros por verificar: {moneda(r.revision)}</div>}
      </div>
      {(r?.nVencidas>0||r?.proxima)&&<div className="space-y-2">
        {r?.nVencidas>0&&<div className="flex items-center gap-2 rounded-lg border border-danger/20 bg-danger-soft px-3 py-2.5 text-danger"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-5 w-5 shrink-0"><path d="M12 3 2 21h20L12 3Z"/><path d="M12 9v5m0 3v1"/></svg><div><p className="text-sm font-bold">{r.nVencidas} {r.nVencidas===1?'cuota vencida':'cuotas vencidas'}</p><p className="text-xs">Hasta {r.atraso} días de atraso</p></div></div>}
        {r?.proxima&&<div className="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-paper px-3 py-2.5"><span className="text-xs font-semibold text-ink-soft">{r.venceHoy?'Vence hoy':'Próximo vencimiento'}</span><span className="text-sm font-bold text-ink">{fechaCorta(r.proxima)}</span></div>}
      </div>}
    </>}
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2"><div><p className="text-xs font-bold text-ink">Avance de pagos</p><p className="text-xs text-ink-soft">{pagadas} de {total} cuotas pagadas</p></div><span className="money text-lg font-extrabold text-brand">{progreso}%</span></div>
      <div role="progressbar" aria-label="Cuotas pagadas" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progreso} className="h-2.5 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-brand" style={{width:progreso+'%'}}/></div>
    </div>
    <div className="rounded-xl border border-line bg-paper p-3">
      <p className="mb-2 text-xs font-bold text-ink">{p.prestamoOrigenId?"Desglose de la renovación":"Desglose del préstamo"}</p>
      {p.prestamoOrigenId&&<div className="mb-3 grid grid-cols-2 gap-2 border-b border-line pb-3">{campo("Deuda anterior incorporada",importe(info.deudaAnterior))}{campo("Dinero nuevo entregado",importe(info.dineroNuevo))}</div>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">{campo(p.prestamoOrigenId?'Nuevo capital':'Capital',moneda(capital))}{campo('Interés',p.montoInteres!=null?moneda(Number(p.montoInteres)):'—')}{campo('Seguro',moneda(Number(p.montoSeguro||0)))}</div>
      {p.montoTotalAPagar!=null&&<div className="mt-3 flex flex-wrap items-center justify-between gap-1 border-t border-line pt-2"><span className="text-xs font-semibold text-ink-soft">Total pactado</span><span className="money text-base font-extrabold text-ink">{moneda(Number(p.montoTotalAPagar)+Number(p.montoSeguro||0))}</span></div>}
    </div>
    {cancelado&&p.fechaCompletado&&<p className="text-xs text-success">Cancelado: {fechaCorta(p.fechaCompletado)}</p>}
    {p.estadoSolicitud===ESTADO_SOLICITUD.RECHAZADO&&p.motivoRechazoCredito&&<p className="rounded-lg bg-danger-soft p-2 text-xs text-danger">Motivo: {p.motivoRechazoCredito}</p>}
  </div>
}

function AccesoPrestamos({prestamos,activos,cronogramas,hoy,onAbrir,onCobrar,opciones}){
  const r=resumirCobranzaCliente(prestamos,cronogramas,hoy,opciones)
  return <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
    <div className="bg-brand p-4 text-white">
      <p className="text-xs font-bold uppercase tracking-widest text-white/80">Saldo pendiente de cobro</p>
      <p className="money mt-1 text-2xl font-extrabold">{r.listo?moneda(r.saldo):'—'}</p>
      <div className="mt-3 grid grid-cols-2 gap-3 border-t border-white/20 pt-3">
        <div><p className="text-xs text-white/80">Préstamos activos</p><p className="text-lg font-bold">{activos}</p></div>
        <div><p className="text-xs text-white/80">Cuotas vencidas</p><p className="text-lg font-bold">{r.listo?r.vencidas:'—'}</p></div>
      </div>
      {r.revision>0&&<p className="mt-2 text-xs text-white/90">Por verificar: {moneda(r.revision)}</p>}
    </div>
    <div className="px-3 pt-3">
      {r.cobrables>0&&onCobrar?<button type="button" onClick={onCobrar} className="flex w-full items-center gap-3 rounded-xl bg-brand px-3 py-3 text-left font-bold text-white"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 shrink-0"><path d="M20 8V5a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h14v11H6a3 3 0 0 1-3-3V6"/><path d="M20 12h-4a2 2 0 0 0 0 4h4"/></svg><span className="min-w-0 flex-1"><span className="block text-sm font-extrabold">Cobranza rápida</span><span className="block text-xs text-white/80">{r.cobrables} {r.cobrables===1?'cuota disponible':'cuotas disponibles'}</span></span><span aria-hidden="true">›</span></button>:null}
      {r.sinDeuda&&<div role="status" className="flex items-center gap-2 rounded-xl border border-success/20 bg-success-soft p-3 text-success"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 shrink-0"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg><span className="text-sm font-extrabold">No tiene deudas pendientes</span></div>}
      {!r.listo&&<details className="mt-2 rounded-lg bg-paper p-2 text-xs text-ink-soft"><summary className="cursor-pointer font-semibold">Saldo pendiente de confirmar · Ver motivo</summary><ul className="mt-2 space-y-1">{r.incidencias.map((inc,i)=><li key={inc.prestamoId||i}>{inc.prestamoId?numeroVisible({numeroCliente:inc.numeroCliente})+' · ':''}{inc.motivo}</li>)}</ul></details>}
      {r.listo&&!r.sinDeuda&&!r.cobrables&&<p role="status" className="rounded-xl bg-gold-soft p-3 text-sm font-bold text-gold">{r.revision>0?'Tiene pagos por verificar':'Tiene saldo pendiente, sin cuotas disponibles para cobrar'}</p>}
    </div>
    <button type="button" onClick={onAbrir} className="flex w-full items-center justify-between gap-3 p-4 text-left text-brand"><span><span className="block text-sm font-extrabold">Ver préstamos</span><span className="block text-xs text-ink-soft">{prestamos.length} registrados · Cronogramas y pagos</span></span><span aria-hidden="true" className="text-xl">›</span></button>
  </section>
}

function FilaPrestamoCompacta({prestamo:p,datos,hoy}){
 const r=calcularResumenCuotas(p,datos,hoy)
 const aprobado=solicitudEstaAprobada(p)
 const total=Number(p.totalCuotas||0),pagadas=r?r.pagadas:Number(p.cuotasPagadas||0)
 const cancelado=total>0&&pagadas>=total
 const estado=p.estadoSolicitud===ESTADO_SOLICITUD.RECHAZADO?'Rechazado':!aprobado?'Por aprobar':p.renovado?'Renovado':cancelado?'Cancelado':!r?'Sin verificar':r.nVencidas?'Vencido':r.venceHoy?'Vence hoy':r.revision>0?'Por verificar':r.proxima&&Date.parse(r.proxima)-Date.parse(hoy)<=3*86400000?'Próximo a vencer':'Al día'
 const color=['Vencido','Rechazado'].includes(estado)?'bg-danger-soft text-danger':['Por aprobar','Por verificar','Vence hoy','Próximo a vencer'].includes(estado)?'bg-gold-soft text-gold':'bg-brand-soft text-brand'
 const numero=Number.isSafeInteger(p.numeroCliente)&&p.numeroCliente>0?'N.º '+String(p.numeroCliente).padStart(3,'0'):'Sin número'
 const saldo=aprobado&&!p.renovado&&r?moneda(r.saldo):'—'
 return <div className="fila-prestamo-compacta">
   <div className="min-w-0"><p className="text-lg font-extrabold text-brand">Préstamo {numero}</p><p className="text-xs text-ink-soft">{TIPO_CUOTA_LABELS[p.tipoCuota]||'—'} · {total} cuotas</p><p className="text-xs text-ink-soft">Inicio: {fechaCorta(p.fechaInicio)}</p></div>
   <div className="min-w-0"><p className="text-xs text-ink-soft">Capital prestado</p><p className="money text-lg font-bold">{moneda(Number(p.montoPrestado||0))}</p></div>
   <div className="min-w-0"><p className="text-xs text-ink-soft">Saldo pendiente</p><p className={'money text-lg font-extrabold '+(estado==='Vencido'?'text-danger':'text-brand')}>{saldo}</p></div>
   <div className="min-w-0"><span className={'inline-block rounded-full px-2.5 py-1 text-xs font-bold '+color}>{estado}</span><p className="mt-1 text-xs text-ink-soft">{pagadas}/{total} cuotas pagadas</p>{aprobado&&!p.renovado&&!cancelado&&r?.nVencidas>0&&<p className="text-xs font-semibold text-danger">{r.nVencidas} vencidas · {r.atraso} días</p>}</div>
   <div className="fila-prestamo-accion rounded-lg bg-brand-soft px-3 py-2.5 text-center text-xs font-bold text-brand">Ver detalle y cronograma ⌄</div>
 </div>
}

function HistorialPagos({cliente,prestamos,cronogramas,hoy}){
 const {aprobados,completos,error,incompleto,filas,pagadas,verificadas,puntuales,porcentaje,cerrados,activos,vencidas,inicio,monto,maxAtrasoPagadas,maxAtrasoActual,saldo,revision,dias}=calcularHistorialPagos(prestamos,cronogramas,hoy)
 const dato=(n,v)=><div key={n} className="flex items-center justify-between gap-3 border-b border-line py-3 last:border-0"><span className="text-sm text-ink-soft">{n}</span><strong className="text-right text-sm text-ink">{v}</strong></div>
 return <section className="space-y-3"><header className="rounded-2xl bg-brand p-4 text-white"><p className="text-xs uppercase tracking-widest text-white/80">Préstamos Jhairo</p><h1 className="text-2xl font-extrabold uppercase">Historial de pagos</h1><p className="mt-2 break-words text-sm">{cliente.nombre}</p></header>
 {(error||incompleto)?<p role="alert" className="rounded-xl bg-danger-soft p-3 text-sm text-danger">No se pudo verificar todo el historial.</p>:!completos?<p className="p-3 text-sm text-ink-soft">Consultando cronogramas…</p>:<>
 <section className="space-y-3 rounded-2xl border border-line bg-surface p-4"><h2 className="font-extrabold text-brand">Puntualidad de cuotas pagadas</h2><p className="text-3xl font-extrabold text-brand">{porcentaje===null?'Sin datos suficientes':porcentaje+'%'}</p>{porcentaje!==null&&<div className="h-3 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-brand" style={{width:porcentaje+'%'}}/></div>}<p className="text-xs text-ink-soft">{puntuales} de {verificadas.length} cuotas verificables pagadas a tiempo.</p>{pagadas.length>verificadas.length&&<p className="text-xs text-ink-soft">{pagadas.length-verificadas.length} cuotas sin fechas históricas verificables, excluidas del porcentaje.</p>}</section>
 <section className="rounded-2xl border border-line bg-surface p-4"><h2 className="mb-3 font-extrabold text-brand">HISTORIAL DE PRÉSTAMOS</h2><div className="grid grid-cols-3 gap-2">{[['Total',aprobados.length,'text-brand'],['Cancelados',cerrados.length,'text-success'],['Activos',activos.length,'text-brand']].map(([n,v,color])=><div key={n} className="min-w-0 rounded-xl bg-paper px-1 py-3 text-center"><p className={'text-xl font-extrabold '+color}>{v}</p><p className="text-xs text-ink-soft">{n}</p></div>)}</div>{dato('Renovaciones registradas',aprobados.filter(p=>p.renovado).length)}{dato('Recalendarizaciones',aprobados.reduce((s,p)=>s+Number(p.vecesRecalendarizado||0),0))}{dato('Cuotas pagadas',pagadas.length)}{dato('Días de historial',inicio?Math.max(0,dias(hoy,inicio)):'—')}{dato('Saldo pendiente de cobro',saldo===null?'Sin verificar':moneda(saldo))}{revision>0&&dato('Cobros por verificar',moneda(revision))}{dato('Cuotas vencidas actuales',vencidas.length)}{dato('Mayor atraso actual',<span className={maxAtrasoActual>0?'text-danger':'text-brand'}>{maxAtrasoActual} días</span>)}{dato('Mayor atraso en cuotas pagadas',maxAtrasoPagadas===null?'—':maxAtrasoPagadas+' días')}{dato('Cuotas con abonos pendientes',filas.filter(({p,q})=>!p.renovado&&q.estado===ESTADO_CUOTA.PENDIENTE&&Number(q.montoPagado)>0).length)}</section>
 <section className="rounded-2xl border border-line bg-surface p-4"><h2 className="font-extrabold text-brand">Importes históricos</h2>{dato('Capital de operaciones aprobadas',moneda(monto))}{dato('Interés pactado histórico',moneda(aprobados.reduce((s,p)=>s+Number(p.montoInteres||0),0)))}<p className="text-xs text-ink-soft">Incluye renovaciones; no equivale a desembolsos nuevos ni intereses efectivamente cobrados.</p></section>
 </>}
 </section>
}
