import { resumirCobranzaCliente, motivoSaldoNoVerificado } from '../../utils/cobranzaCliente'
import { BuscadorDestacado } from '../shared/BuscadorDestacado'
import { CabeceraCompacta } from '../shared/CabeceraCompacta'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { collection, collectionGroup, query, where, getDocs, getDocsFromServer, doc, getDoc, getDocFromServer } from 'firebase/firestore'
import { db } from '../../config/firebase'
import { useAuth } from '../../context/AuthContext'
import { useRole } from '../../hooks/useRole'
import { ConfirmarClaveMaestro } from '../shared/ConfirmarClaveMaestro'
import { diaFinanciero } from '../../utils/historialPagos'
import { ModalCobro } from '../shared/ModalCobro'
import { numeroVisible } from '../../services/numeracionPrestamos'
import { ESTADO_CUOTA, TIPO_CUOTA, solicitudEstaAprobada } from '../../models/prestamo'

// Búsqueda local sobre tu cartera, sin nuevas consultas a Firestore.
function coincideBusqueda(cuota, busqueda) {
  const normalizar = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  const termino = normalizar(busqueda)
  if (!termino) return true
  const nombre = normalizar(cuota.clienteNombre)
  if (termino.split(/\s+/).every(palabra => nombre.includes(palabra))) return true
  if (/^[\d\s()+.-]+$/.test(termino)) {
    const numero = termino.replace(/\D/g, '')
    return !!numero && [cuota.clienteDni, cuota.clienteTelefono].some(v => String(v ?? '').replace(/\D/g, '').includes(numero))
  }
  return false
}

const saldoCuota = c => Math.max(Number(c.monto || 0) - Number(c.montoPagado || 0), 0)
async function reintentarConsulta(consultar){
  try{return await consultar()}catch{await new Promise(r=>setTimeout(r,500));return consultar()}
}
const moneda = n => new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(n)

function agruparCobros(cuotas) {
  const clientes = new Map()
  for (const cuota of cuotas) {
    // Los nombres nunca son identificadores; dos homónimos no se mezclan.
    const clienteId = cuota.clienteId || 'sin-cliente:'+cuota.prestamoId
    if (!clientes.has(clienteId)) clientes.set(clienteId,{id:clienteId,clienteId:cuota.clienteId,nombre:cuota.clienteNombre,prestamos:new Map(),cantidad:0,total:0})
    const grupo=clientes.get(clienteId)
    if(!grupo.prestamos.has(cuota.prestamoId)) grupo.prestamos.set(cuota.prestamoId,{id:cuota.prestamoId,numero:cuota.numeroPrestamo,puedeRecalendarizar:cuota.puedeRecalendarizar,cuotas:[],total:0})
    const prestamo=grupo.prestamos.get(cuota.prestamoId)
    prestamo.cuotas.push(cuota)
    prestamo.total+=saldoCuota(cuota)
    grupo.total+=saldoCuota(cuota)
    grupo.cantidad++
  }
  return Array.from(clientes.values(),g=>({...g,prestamos:Array.from(g.prestamos.values())}))
}

function puedeCobrar(c,p,uid,esMaestro){
 return !!p&&solicitudEstaAprobada(p)&&!p.renovado&&p.clienteId===c.clienteId&&!!p.comisionistaId&&p.comisionistaId===c.comisionistaId&&(esMaestro||p.comisionistaId===uid)
}
function diferenciaDias(hoy,fecha){
 return fecha&&hoy?Math.round((Date.parse(hoy)-Date.parse(fecha))/86400000):null
}
function baldeMora(dias){
 if(dias===null)return 'sin-fecha'
 if(dias<0)return 'futuras'
 if(dias===0)return 'hoy'
 if(dias<=7)return 'semana'
 if(dias<=30)return 'mes'
 return 'mas_mes'
}

export default function ChecklistDelDia({rapida=false}) {
  const { usuarioAuth } = useAuth()
  const {esMaestro}=useRole()
  const navigate = useNavigate()
  const location = useLocation()
  const clienteEnfocadoId=rapida?new URLSearchParams(location.search).get('cliente'):null
  const rutaCobros=location.pathname+(clienteEnfocadoId?location.search:'')
  const [clienteEnfocado,setClienteEnfocado]=useState(null)
  const [resumenEnfocado,setResumenEnfocado]=useState(null)
  const [itemsCargados, setItems] = useState([])
  const items=clienteEnfocadoId?itemsCargados.filter(c=>c.clienteId===clienteEnfocadoId):itemsCargados
  const cargaRef=useRef(0)
  const [cargando, setCargando] = useState(true)
  const [errorCarga,setErrorCarga]=useState(false)
  const [cuotaActiva, setCuotaActiva] = useState(null)
  const [confirmacion,setConfirmacion]=useState(null)
  function abrirCobro(cuota){if(esMaestro)setConfirmacion(cuota);else setCuotaActiva(cuota)}
  // Se conserva en la entrada del historial (no en URL ni almacenamiento permanente).
  const vista = usuarioAuth?.uid && location.state?.cobrosDia?.uid===usuarioAuth.uid ? location.state.cobrosDia : {}
  const busqueda = clienteEnfocadoId?'':vista.busqueda || ''
  const filtroMora = vista.filtroMora || 'todos'
  const expandidos = vista.expandidos || {}
  const mostrarTodos = !!vista.mostrarTodos
  function actualizarVista(cambios) {
    navigate({pathname:location.pathname,search:location.search},{replace:true,state:{...location.state,cobrosDia:{...vista,...cambios,uid:usuarioAuth?.uid}}})
  }
  function setBusqueda(valor){actualizarVista({busqueda:valor,expandidos:{},mostrarTodos:false})}
  function setFiltroMora(valor){actualizarVista({filtroMora:valor,mostrarTodos:false})}
  function estaAbierto(id){return expandidos[id] ?? (!!clienteEnfocadoId||!!busqueda.trim())}
  function alternarCliente(id){actualizarVista({expandidos:{...expandidos,[id]:!estaAbierto(id)}})}

  useEffect(() => {
    if (!usuarioAuth) return
    cargar()
    return ()=>{cargaRef.current++}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuarioAuth,esMaestro,rapida,clienteEnfocadoId])

  async function cargar() {
    const solicitud=++cargaRef.current
    setCargando(true)
    setErrorCarga(false)
    try {
      // Collection group query: busca en TODAS las subcolecciones
      // "cuotas" de TODOS los prestamos, filtrando solo por las del
      // comisionista logueado. El filtro comisionistaId == uid es lo
      // que permite que esta consulta pase las Security Rules de
      // "list" (Firestore verifica que el propio query garantice la
      // condicion de la regla).
      const base=collectionGroup(db,'cuotas')
      const estado=where('estado','==',ESTADO_CUOTA.PENDIENTE)
      const q=esMaestro?query(base,estado):query(base,where('comisionistaId','==',usuarioAuth.uid),estado)
      const hoy=diaFinanciero(new Date())
      const prestamosPorId={}
      let pendientes, clienteConfirmado
      setClienteEnfocado(null)
      setResumenEnfocado(null)
      if(clienteEnfocadoId){
        // Consultas por ID exacto: ni homónimos ni cuotas de otras carteras.
        const clienteSnap=await reintentarConsulta(()=>getDocFromServer(doc(db,'clientes',clienteEnfocadoId)))
        if(!clienteSnap.exists()||(!esMaestro&&clienteSnap.data().comisionistaId!==usuarioAuth.uid))throw new Error('Cliente no disponible')
        if(solicitud!==cargaRef.current)return
        clienteConfirmado=clienteSnap.data()
        setClienteEnfocado(clienteConfirmado)
        const snapPrestamos=await reintentarConsulta(()=>getDocsFromServer(query(collection(db,'prestamos'),where('clienteId','==',clienteEnfocadoId))))
        const prestamos=snapPrestamos.docs.map(d=>({...d.data(),id:d.id}))
        const aprobados=prestamos.filter(p=>solicitudEstaAprobada(p)&&!p.renovado)
        const cronogramas={}
        const opciones={clienteId:clienteEnfocadoId,uid:usuarioAuth.uid,esMaestro,prestamosVerificados:!snapPrestamos.metadata.fromCache&&!snapPrestamos.metadata.hasPendingWrites}
        await Promise.all(aprobados.map(async p=>{
          if(!esMaestro&&p.comisionistaId!==usuarioAuth.uid){cronogramas[p.id]={error:true};return}
          prestamosPorId[p.id]=p
          const baseCuotas=collection(db,'prestamos',p.id,'cuotas')
          const consulta=esMaestro?query(baseCuotas):query(baseCuotas,where('comisionistaId','==',usuarioAuth.uid))
          let ultimoDisponible=null
          for(let intento=0;intento<2;intento++){
            if(solicitud!==cargaRef.current)return
            try{
              const snap=await getDocsFromServer(consulta)
              cronogramas[p.id]={rutaConfirmada:true,fromCache:snap.metadata.fromCache||snap.metadata.hasPendingWrites,cuotas:snap.docs.map(d=>({...d.data(),id:d.id,prestamoId:d.data().prestamoId??p.id}))}
              if(!cronogramas[p.id].fromCache)ultimoDisponible=cronogramas[p.id]
              if(!motivoSaldoNoVerificado(p,cronogramas[p.id],hoy,opciones))break
            }catch{cronogramas[p.id]=ultimoDisponible?{...ultimoDisponible,fromCache:true}:{error:true}}
            if(intento===0)await new Promise(r=>setTimeout(r,500))
          }
        }))
        if(solicitud!==cargaRef.current)return
        setResumenEnfocado(resumirCobranzaCliente(prestamos,cronogramas,hoy,opciones))
        pendientes=Object.entries(cronogramas).flatMap(([id,c])=>c.fromCache||c.error?[]:(c.cuotas||[]).filter(q=>q.prestamoId===id)).filter(c=>c.estado===ESTADO_CUOTA.PENDIENTE&&c.clienteId===clienteEnfocadoId)
      }else{
        const snap=await getDocs(q)
        pendientes=snap.docs.map(d=>({...d.data(),id:d.id,prestamoId:d.ref.parent.parent?.id}))
      }
      const bloqueados=new Set(pendientes.filter(c=>c.recalendarizacionPendiente).map(c=>c.prestamoId))
      const candidatas=pendientes
        .filter(c=>c.prestamoId&&c.clienteId&&saldoCuota(c)>0&&!c.recalendarizacionPendiente&&(rapida||diaFinanciero(c.fechaVencimiento)&&diaFinanciero(c.fechaVencimiento)<=hoy))
      await Promise.all([...new Set(candidatas.map(c=>c.prestamoId))].filter(id=>!prestamosPorId[id]).map(async id=>{
        const s=await getDoc(doc(db,'prestamos',id))
        if(s.exists())prestamosPorId[id]=s.data()
      }))
      // Un préstamo pendiente/rechazado o renovado no admite cobros.
      // Verificar la relación cuota/préstamo antes de habilitar el registro.
      const cuotasDeHoy=candidatas.filter(c=>puedeCobrar(c,prestamosPorId[c.prestamoId],usuarioAuth.uid,esMaestro))
      const datosPorCliente={}
      await Promise.all([...new Set(cuotasDeHoy.map(c=>c.clienteId))].map(async id=>{
        let datos=id===clienteEnfocadoId?clienteConfirmado:null
        if(!datos){const s=await getDoc(doc(db,'clientes',id));if(s.exists())datos=s.data()}
        if(datos){
          const {nombre,dni,telefono}=datos
          datosPorCliente[id]={clienteNombre:nombre||'Cliente',clienteDni:dni,clienteTelefono:telefono}
        }
      }))
      const numerosPorPrestamo=Object.fromEntries(Object.entries(prestamosPorId).map(([id,p])=>[id,numeroVisible(p)]))
      const conNombre = cuotasDeHoy
        .filter(c=>datosPorCliente[c.clienteId])
        .map((c) => ({ ...c, ...datosPorCliente[c.clienteId], numeroPrestamo:numerosPorPrestamo[c.prestamoId]||'Número no disponible', puedeRecalendarizar:!bloqueados.has(c.prestamoId)&&[TIPO_CUOTA.SEMANAL,TIPO_CUOTA.QUINCENAL,TIPO_CUOTA.MENSUAL].includes(prestamosPorId[c.prestamoId]?.tipoCuota)&&Number(prestamosPorId[c.prestamoId]?.montoInteres)>0 }))
        .sort((a, b) => {
          const fa = a.fechaVencimiento?.toDate ? a.fechaVencimiento.toDate() : new Date(a.fechaVencimiento)
          const fb = b.fechaVencimiento?.toDate ? b.fechaVencimiento.toDate() : new Date(b.fechaVencimiento)
          return fa - fb
        })

      if(solicitud===cargaRef.current)setItems(conNombre)
    } catch (err) {
      console.error('[ChecklistDelDia]', err)
      if(solicitud===cargaRef.current)setErrorCarga(true)
    } finally {
      if(solicitud===cargaRef.current)setCargando(false)
    }
  }

  function onPagoExitoso() {
    setCuotaActiva(null)
    cargar() // recarga la lista: la cuota pagada desaparece sola
  }

  const totalACobrar = items.reduce((acc,c)=>acc+saldoCuota(c),0)
  const hoy = new Date()

  function diasVencido(cuota){return diferenciaDias(diaFinanciero(hoy),diaFinanciero(cuota.fechaVencimiento))}
  const itemsFiltrados = items.filter(c => (filtroMora === 'todos' || baldeMora(diasVencido(c)) === filtroMora) && coincideBusqueda(c, busqueda))

  const cantidades = items.reduce((map,c)=>{
    const categoria=baldeMora(diasVencido(c))
    map[categoria]=(map[categoria]||0)+1
    return map
  },{todos:items.length})
  const grupos = agruparCobros(itemsFiltrados)
  const gruposVisibles = !rapida||mostrarTodos ? grupos : grupos.slice(0,3)

  const buscador = (!clienteEnfocadoId&&!cargando && !errorCarga && items.length > 0 && (
          <div className={rapida?"mb-2":"mb-4"}>
            <BuscadorDestacado value={busqueda} onChange={e=>setBusqueda(e.target.value)} onClear={()=>setBusqueda('')}/>
            {!!busqueda.trim()&&<p role="status" className="mt-1.5 px-1 text-xs text-ink-soft">{itemsFiltrados.length} {itemsFiltrados.length===1?'cuota encontrada':'cuotas encontradas'} · {grupos.length} {grupos.length===1?'cliente':'clientes'}</p>}
          </div>
        ))
  const opcionesRapidas = [
    ['todos','Todos'],['hoy','Vencen hoy'],['futuras','Próximas'],
    ['semana','Venc. 1–7 días'],['mes','Venc. 8–30 días'],['mas_mes','Venc. +30 días'],
  ]

  return (
    <div className="min-h-screen bg-paper pb-28">
      <CabeceraCompacta titulo={rapida?"Cobranza rápida":"Cobros del día"} subtitulo={rapida?clienteEnfocado?.nombre:hoy.toLocaleDateString('es-PE',{day:'2-digit',month:'long',year:'numeric'})} onVolver={()=>{if(window.history.state?.idx>0)navigate(-1);else navigate(clienteEnfocadoId?'/clientes/'+encodeURIComponent(clienteEnfocadoId):'/')}}/>

      <div className={rapida?"mx-auto max-w-lg px-4 py-3":"mx-auto max-w-lg px-4 py-5"}>
        {rapida&&buscador}
        {clienteEnfocadoId&&!cargando&&!errorCarga&&resumenEnfocado&&!resumenEnfocado.listo&&<div role="status" className="mb-2 rounded-xl border border-gold/20 bg-gold-soft p-3 text-xs text-gold"><div className="flex items-center justify-between gap-2"><p className="font-bold">Saldo pendiente de confirmar</p><button type="button" onClick={cargar} className="shrink-0 rounded-lg border border-gold/30 bg-surface px-2.5 py-1.5 font-bold">Reintentar</button></div><details className="mt-1"><summary className="cursor-pointer font-semibold">Ver motivo ({resumenEnfocado.incidencias.length})</summary><ul className="mt-2 space-y-1">{resumenEnfocado.incidencias.map((inc,i)=><li key={inc.prestamoId||i}>{inc.prestamoId?numeroVisible({numeroCliente:inc.numeroCliente})+' · ':''}{inc.motivo}</li>)}</ul></details></div>}
        {clienteEnfocadoId&&!cargando&&!errorCarga&&resumenEnfocado?.revision>0&&<p className="mb-2 rounded-lg bg-gold-soft p-2 text-xs font-bold text-gold">Pagos por verificar: {moneda(resumenEnfocado.revision)}</p>}
        {rapida&&!cargando&&!errorCarga&&items.length>0&&<div className="mb-3 grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-center gap-2 rounded-xl border border-line bg-surface p-2">
          <select aria-label="Filtrar cuotas por vencimiento" value={filtroMora} onChange={e=>setFiltroMora(e.target.value)} className="min-h-10 w-full min-w-0 rounded-lg border border-line bg-paper px-2 text-sm font-semibold text-ink focus-visible:outline-brand">
            {opcionesRapidas.map(([valor,label])=><option key={valor} value={valor}>{label} ({cantidades[valor]||0})</option>)}
          </select>
          <div className="min-w-0 text-right"><p className="text-[11px] leading-tight text-ink-soft">{clienteEnfocadoId?(resumenEnfocado?.listo&&Math.round(resumenEnfocado.saldo*100)===Math.round(totalACobrar*100)?'Saldo total':'Disponible para cobrar'):'Saldo total'} · {items.length} cuotas</p><p className="money break-words text-sm font-extrabold leading-tight text-brand">{moneda(totalACobrar)}</p></div>
        </div>}
        {!rapida && !cargando && !errorCarga && items.length > 0 && (
          <div className="mb-5 rounded-2xl border border-brand/30 bg-brand-soft p-4 flex items-center justify-between">
            <div>
              <p className="text-sm text-brand">Por cobrar hoy</p>
              <p className="text-xs text-brand/70">{items.length} cuota{items.length > 1 ? 's' : ''}</p>
            </div>
            <p className="money text-2xl font-bold text-brand">{moneda(totalACobrar)}</p>
          </div>
        )}

        {!rapida && !cargando && !errorCarga && items.length > 0 && (
          <div role="group" aria-label="Filtrar cuotas por vencimiento" className="mb-3 grid grid-cols-6 gap-1.5">
            {[
              {valor:'todos',label:'Todos',color:'border-line bg-surface text-brand',principal:true},
              {valor:'hoy',label:'Vencen hoy',color:'border-gold/20 bg-gold-soft text-gold',principal:true},
              {valor:'semana',label:'Venc. 1–7 días',color:'border-danger/15 bg-danger-soft text-danger'},
              {valor:'mes',label:'Venc. 8–30 días',color:'border-danger/15 bg-danger-soft text-danger'},
              {valor:'mas_mes',label:'Venc. +30 días',color:'border-danger/15 bg-danger-soft text-danger'},
            ].map(({valor,label,color,principal})=>{
              const activo=filtroMora===valor
              const cantidad=cantidades[valor]||0
              return <button key={valor} type="button" aria-pressed={activo} aria-label={label+', '+cantidad+' cuotas'} onClick={()=>setFiltroMora(valor)} className={(principal?'col-span-3':'col-span-2')+' flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1.5 text-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand '+(activo?'border-brand bg-brand text-white shadow-sm':color)}>
                <span className="text-[11px] font-bold leading-tight">{label}</span>
                <span className="text-base font-extrabold leading-none tabular-nums">{cantidad}</span>
              </button>
            })}
          </div>
        )}

        {!rapida&&buscador}

        {!cargando&&errorCarga&&<div role="alert" className="rounded-xl border border-danger/20 bg-danger-soft p-4 text-center text-sm text-danger">No se pudieron cargar los cobros.<button type="button" onClick={cargar} className="mt-2 block w-full font-bold underline">Reintentar</button></div>}
        {cargando && <p className="text-center text-ink-soft py-10">Cargando...</p>}

        {!cargando && !errorCarga && items.length === 0 && (
          <div className="rounded-2xl border border-dashed border-line p-8 text-center">
            {clienteEnfocadoId?<><p className={resumenEnfocado?.sinDeuda?'text-success font-extrabold':'text-ink font-bold'}>{resumenEnfocado?.sinDeuda?'No tiene deudas pendientes':!resumenEnfocado?.listo?'No se pudo verificar el saldo completo':resumenEnfocado.revision>0?'Tiene pagos por verificar':'No hay cuotas disponibles para cobrar'}</p>{resumenEnfocado?.listo&&resumenEnfocado.saldo>0&&<p className="mt-1 text-sm text-ink-soft">Saldo pendiente: {moneda(resumenEnfocado.saldo)}</p>}</>:<><p className="text-ink font-medium">{rapida?'No hay cuotas pendientes disponibles para cobrar':'No tienes cobros pendientes por hoy'}</p></>}
          </div>
        )}

        {!cargando && !errorCarga && items.length > 0 && itemsFiltrados.length === 0 && (
          <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-ink-soft">
            {busqueda.trim()?'No hay cobros que coincidan con la búsqueda y los filtros.':'No hay ninguna cuota en ese rango de atraso.'}
          </div>
        )}

        {!cargando && !errorCarga && <ul id="lista-cobros-dia" className="space-y-3">
          {gruposVisibles.map(grupo=>{
            const abierto=estaAbierto(grupo.id)
            const vencidas=grupo.prestamos.reduce((n,p)=>n+p.cuotas.filter(c=>diasVencido(c)>0).length,0)
            return <li key={grupo.id} className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
              <button type="button" aria-expanded={abierto} onClick={()=>alternarCliente(grupo.id)} className="flex w-full items-center gap-3 p-3 text-left">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand">{(grupo.nombre||'?').trim().slice(0,1).toUpperCase()}</span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-base font-extrabold text-ink">{grupo.nombre}</span>
                  {esMaestro&&<span className="block text-xs text-ink-soft">{grupo.prestamos.every(p=>p.cuotas.every(q=>q.comisionistaId===usuarioAuth?.uid))?'Mi cartera':'Cartera de comisionista'}</span>}
                  <span className="block text-xs font-medium text-ink-soft">{grupo.cantidad} {grupo.cantidad===1?'cuota':'cuotas'}{vencidas>0&&<span className="text-danger"> · {vencidas} {vencidas===1?'vencida':'vencidas'}</span>}</span>
                </span>
                <span className="shrink-0 text-right font-extrabold text-brand money text-sm">{moneda(grupo.total)}</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={'h-5 w-5 shrink-0 text-brand '+(abierto?'rotate-180':'')}><path d="m6 9 6 6 6-6"/></svg>
              </button>
              {abierto&&<div className="space-y-3 border-t border-line p-3">
                {grupo.clienteId&&!clienteEnfocadoId&&<Link to={`/clientes/${grupo.clienteId}`} state={{desdeCobrosDia:true,cobrosDia:vista,rutaCobros}} className="block text-right text-xs font-bold text-brand">Ver ficha del cliente ›</Link>}
                {grupo.prestamos.map(prestamo=><section key={prestamo.id} className="overflow-hidden rounded-xl border border-line bg-paper">
                  <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                    <h3 className="text-sm font-extrabold text-brand">Préstamo {prestamo.numero}</h3>
                    <span className="money text-sm font-bold text-ink">{moneda(prestamo.total)}</span>
                  </header>
                  <ul className="space-y-1.5 px-2 pb-2">
                    {prestamo.cuotas.map(cuota=>{
                      const dias=diasVencido(cuota)
                      const tieneAbono=cuota.montoPagado>0
                      const vencida=dias>0&&!tieneAbono
                      return <li key={cuota.id} className={'rounded-lg border p-2.5 '+(vencida?'border-danger/20 bg-danger-soft':tieneAbono?'border-brand/20 bg-brand-soft':'border-line bg-surface')}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-ink">Cuota {cuota.numero}</p>
                            <p className={'text-xs '+(dias>0?'font-semibold text-danger':'text-ink-soft')}>{dias===null?'Fecha sin verificar':dias>0?dias+' '+(dias===1?'día':'días')+' de atraso':dias<0?'Vence en '+(-dias)+' '+(dias===-1?'día':'días'):'Vence hoy'}</p>
                            {tieneAbono&&<p className="text-xs text-brand">Abonado {moneda(Number(cuota.montoPagado))}</p>}
                          </div>
                          <span className="money shrink-0 whitespace-nowrap text-sm font-bold text-ink">{moneda(saldoCuota(cuota))}</span>
                          <button type="button" onClick={()=>abrirCobro(cuota)} className={'shrink-0 rounded-lg px-3 py-2 text-sm font-bold text-white '+(vencida?'bg-danger':'bg-brand')}>Cobrar</button>
                        </div>
                      </li>
                    })}
                  </ul>
                  {prestamo.id&&grupo.clienteId&&<div className={`grid gap-2 border-t border-line bg-surface p-2 ${prestamo.puedeRecalendarizar?'grid-cols-2':'grid-cols-1'}`}>
                    <Link to={`/clientes/${grupo.clienteId}?seccion=prestamos&prestamo=${encodeURIComponent(prestamo.id)}`} state={{desdeCobrosDia:true,desdePrestamoCobros:true,cobrosDia:vista,rutaCobros}} onClick={()=>window.scrollTo(0,0)} className="flex items-center justify-center gap-1 rounded-lg border border-line bg-surface px-2 py-2.5 text-center text-xs font-bold text-brand sm:text-sm">
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className="h-4 w-4 shrink-0"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/></svg>Ver cronograma
                    </Link>
                    {prestamo.puedeRecalendarizar&&<Link to={`/clientes/${grupo.clienteId}?seccion=prestamos&prestamo=${encodeURIComponent(prestamo.id)}`} state={{desdeCobrosDia:true,desdePrestamoCobros:true,accionCobros:'recalendarizar',cobrosDia:vista,rutaCobros}} onClick={()=>window.scrollTo(0,0)} className="flex items-center justify-center rounded-lg border border-brand/20 bg-brand-soft px-2 py-2.5 text-center text-xs font-bold text-brand sm:text-sm">Recalendarizar</Link>}
                  </div>}
                </section>)}
              </div>}
            </li>
          })}
        </ul>}
        {rapida&&!cargando&&!errorCarga&&grupos.length>3&&<button type="button" aria-expanded={mostrarTodos} aria-controls="lista-cobros-dia" onClick={()=>{actualizarVista({mostrarTodos:!mostrarTodos});if(mostrarTodos)document.getElementById('lista-cobros-dia')?.scrollIntoView({block:'start'})}} className="mt-3 w-full rounded-xl border border-brand/20 bg-surface p-3 text-sm font-bold text-brand">{mostrarTodos?'Mostrar menos ↑':'Mostrar todos ('+grupos.length+') ↓'}</button>}
      </div>

      {confirmacion&&<ConfirmarClaveMaestro mensaje="Ingresa tu PIN para confirmar este cobro directo." onCancelar={()=>setConfirmacion(null)} onConfirmar={()=>{setCuotaActiva(confirmacion);setConfirmacion(null)}}/>}
      {cuotaActiva && (
        <ModalCobro
          cuota={cuotaActiva}
          prestamoId={cuotaActiva.prestamoId}
          comisionistaId={cuotaActiva.comisionistaId}
          clienteId={cuotaActiva.clienteId}
          onCerrar={onPagoExitoso}
        />
      )}
    </div>
  )
}
