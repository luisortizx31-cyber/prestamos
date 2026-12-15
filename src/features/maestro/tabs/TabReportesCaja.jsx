import { useState, useEffect } from 'react'
import { numeroVisible } from '../../../services/numeracionPrestamos'
import { Link } from 'react-router-dom'
import { collectionGroup, collection, getDocs, query, where } from 'firebase/firestore'
import { doc, getDoc } from 'firebase/firestore'
import { db, auth } from '../../../config/firebase'
import {
  listarTodosLosPrestamos,
  marcarComisionesComoPagadas,
  deshacerPagoComision,
} from '../../../services/prestamosService'
import { BotonExportarExcel } from '../../shared/BotonExportarExcel'
import { etiquetaCorte } from '../../../services/comisionService'
import { ESTADO_CUOTA, ESTADO_SOLICITUD, METODO_PAGO, solicitudEstaAprobada } from '../../../models/prestamo'

const MESES_RIESGO = 4

export default function TabReportesCaja({moduloInicial}={}) {
  const [resumen, setResumen] = useState(null)
  const [comisiones, setComisiones] = useState([])
  const [comisionesSinResponsable,setComisionesSinResponsable]=useState(0)
  const [comisionesPagadas, setComisionesPagadas] = useState([])
  const [verHistorialComisiones, setVerHistorialComisiones] = useState(false)
  const [procesandoComision, setProcesandoComision] = useState(null) // key del grupo en proceso
  const [seleccionComisiones,setSeleccionComisiones]=useState({})
  const [avisoComision,setAvisoComision]=useState('')
  const [riesgosos, setRiesgosos] = useState([])
  const [rawData, setRawData] = useState({ prestamos: [], cuotasPagadas: [] })
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState(null)
  const [vista, setVista] = useState(()=>['comision','movimientos','reportes'].includes(moduloInicial)?moduloInicial:'resumen')
  const [periodo,setPeriodo]=useState('hoy')
  const [filtroComisionista,setFiltroComisionista]=useState('')
  const [filtroMetodo,setFiltroMetodo]=useState('todos')
  const [limite,setLimite]=useState(30)

  const hoy = new Date()
  const [mesSeleccionado, setMesSeleccionado] = useState({
    year: hoy.getFullYear(),
    month: hoy.getMonth(),
  })

  async function cargar() {
    setCargando(true)
    setErrorCarga(null)
    try {
      const [prestamosSinFiltrar, snapCuotasPagadas, snapComisionistas, snapRecalendarizaciones] = await Promise.all([
        listarTodosLosPrestamos(),
        getDocs(query(collectionGroup(db, 'cuotas'), where('estado', '==', ESTADO_CUOTA.PAGADO))),
        getDocs(query(collection(db, 'usuarios'), where('role', '==', 'collector'))),
        getDocs(
          query(collection(db, 'recalendarizaciones'), where('estado', '==', ESTADO_SOLICITUD.APROBADO))
        ),
      ])

      // Solo las solicitudes aprobadas cuentan para la caja: una que
      // sigue pendiente o que el Maestro rechazo no desembolso plata de
      // verdad, asi que no deberia sumar en "Prestado hoy" ni en ningun
      // otro total (ver solicitudEstaAprobada en models/prestamo.js).
      const prestamos = prestamosSinFiltrar.filter(solicitudEstaAprobada)

      const cuotasPagadas = snapCuotasPagadas.docs.map(d=>({...d.data(),prestamoId:d.ref.parent.parent.id})).filter(q=>prestamos.some(p=>p.id===q.prestamoId))
      // Solo las aprobadas por el Maestro cuentan para la caja — las
      // que siguen pendientes de revision (ver ConciliacionCaja.jsx)
      // todavia no movieron nada de verdad.
      const recalendarizaciones = snapRecalendarizaciones.docs.map((d) => d.data())
      const nombresComisionista = {}
      snapComisionistas.docs.forEach((d) => {
        nombresComisionista[d.id] = d.data().nombre
      })

      setRawData({ prestamos, cuotasPagadas, recalendarizaciones, nombresComisionista })

      // Totales globales
      const totalPrestado = prestamos.reduce((acc, p) => acc + (p.montoPrestado || 0), 0)
      const totalSeguro = prestamos.reduce((acc, p) => acc + (p.montoSeguro || 0), 0)
      const totalCobrado = cuotasPagadas.reduce((acc, c) => acc + (c.monto || 0), 0)
      const cobradoYape = cuotasPagadas
        .filter((c) => c.metodoPago === METODO_PAGO.YAPE)
        .reduce((acc, c) => acc + (c.monto || 0), 0)
      const cobradoEfectivo = cuotasPagadas
        .filter((c) => c.metodoPago === METODO_PAGO.EFECTIVO)
        .reduce((acc, c) => acc + (c.monto || 0), 0)
      const totalCuotasEsperadas = prestamos.reduce((acc, p) => acc + (p.totalCuotas || 0), 0)
      const totalCuotasPagadasCount = prestamos.reduce((acc, p) => acc + (p.cuotasPagadas || 0), 0)
      const montoTotalAPagar = prestamos.reduce((acc, p) => acc + (p.montoTotalAPagar || 0), 0)
      const totalPendienteCobro = Math.max(montoTotalAPagar - totalCobrado, 0)

      // "Solo interes" (recalendarizaciones): no cuenta como cuota
      // pagada (el capital no se mueve), asi que se muestra aparte —
      // mezclarlo con totalCobrado haria parecer que se recupero mas
      // capital del que realmente se recupero.
      const totalInteresRecalendarizado = recalendarizaciones.reduce(
        (acc, r) => acc + (r.montoInteresPagado || 0), 0
      )

      // Totales de hoy
      const inicioHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
      const prestadoHoy = sumarEnRango(prestamos, 'creadoEn', inicioHoy, null, 'montoPrestado')
      const cobradoHoy = sumarEnRango(cuotasPagadas, 'fechaAprobacion', inicioHoy, null, 'monto')
      const prestamosHoy = contarEnRango(prestamos, 'creadoEn', inicioHoy, null)
      const cuotasHoy = contarEnRango(cuotasPagadas, 'fechaAprobacion', inicioHoy, null)
      const interesRecalendarizadoHoy = sumarEnRango(
        recalendarizaciones, 'fechaAprobacion', inicioHoy, null, 'montoInteresPagado'
      )

      setResumen({
        totalPrestado, totalSeguro, totalCobrado,
        cobradoYape, cobradoEfectivo,
        totalPendienteCobro, totalCuotasEsperadas,
        totalCuotasPagadasCount, cantidadPrestamos: prestamos.length,
        prestadoHoy, cobradoHoy, prestamosHoy, cuotasHoy,
        totalInteresRecalendarizado, interesRecalendarizadoHoy,
      })

      // Comisiones por comisionista, agrupadas por corte Y por el mes/año
      // real de ese corte (no solo "corte 1 o 2" — eso mezclaria para
      // siempre el corte 1 de enero con el de marzo). Separadas en
      // pendientes de pago / ya pagadas segun comisionPagada, para que
      // el Maestro pueda marcar un grupo como pagado y que deje de
      // aparecer como pendiente (ver marcarComisionesComoPagadas).
      const idsClientes=[...new Set(prestamos.filter(p=>p.comisionGanada&&p.clienteId).map(p=>p.clienteId))]
      const nombresClientes={}
      await Promise.all(idsClientes.map(async id=>{try{const s=await getDoc(doc(db,'clientes',id));if(s.exists())nombresClientes[id]=s.data().nombre}catch{}}))
      function agruparComisiones(lista) {
        const mapa = {}
        lista.forEach((p) => {
          const fechaPago = aFechaJS(p.fechaPagoComision)
          const periodo = fechaPago
            ? `${fechaPago.getFullYear()}-${fechaPago.getMonth()}`
            : 'sin-fecha'
          const key = `${p.comisionistaId}-${p.cortePago}-${periodo}`
          if (!mapa[key]) {
            mapa[key] = {
              key,
              comisionistaId: p.comisionistaId,
              comisionistaNombre: p.comisionistaId===auth.currentUser?.uid?'Mi cartera (Maestro)':nombresComisionista[p.comisionistaId] || 'Responsable no identificado',
              corte: p.cortePago,
              fechaPago: p.fechaPagoComision,
              total: 0,
              cantidad: 0,
              prestamoIds: [],
              detalle: [],
            }
          }
          mapa[key].total += p.comisionGanada
          mapa[key].cantidad += 1
          mapa[key].prestamoIds.push(p.id)
          mapa[key].detalle.push({id:p.id,clienteId:p.clienteId,nombre:nombresClientes[p.clienteId]||p.clienteNombre||p.nombreCliente||'Cliente no disponible',numero:numeroVisible(p),capital:Number(p.montoPrestado||0),comision:Number(p.comisionGanada||0),pagadaEn:p.comisionPagadaEn})
        })
        return Object.values(mapa)
      }

      const prestamosConComision = prestamos.filter((p) => Number(p.comisionGanada)>0)
      const idsComisionistas=new Set(snapComisionistas.docs.map(d=>d.id))
      setComisionesSinResponsable(prestamosConComision.filter(p=>!p.comisionPagada&&p.comisionistaId!==auth.currentUser?.uid&&!idsComisionistas.has(p.comisionistaId)).length)
      setComisiones(agruparComisiones(prestamosConComision.filter((p) => !p.comisionPagada&&idsComisionistas.has(p.comisionistaId))))
      setComisionesPagadas(agruparComisiones(prestamosConComision.filter((p) => p.comisionPagada)))

      // Clientes riesgosos (>4 meses de retraso)
      const limiteRiesgo = new Date(hoy)
      limiteRiesgo.setMonth(limiteRiesgo.getMonth() - MESES_RIESGO)

      const snapPendientes = await getDocs(
        query(collectionGroup(db, 'cuotas'), where('estado', '==', ESTADO_CUOTA.PENDIENTE))
      )
      const activosIds=new Set(prestamos.filter(p=>!p.renovado&&!(p.totalCuotas>0&&p.cuotasPagadas>=p.totalCuotas)).map(p=>p.id))
      const pendientes=snapPendientes.docs.map(d=>({...d.data(),prestamoId:d.ref.parent.parent.id})).filter(q=>activosIds.has(q.prestamoId))
      setRawData(prev=>({...prev,pendientes}))
      const masAntiguaPorCliente = {}
      snapPendientes.docs.forEach((d) => {
        if(!activosIds.has(d.ref.parent.parent.id))return
        const cuota = d.data()
        const fechaVenc = aFechaJS(cuota.fechaVencimiento)
        if (!fechaVenc || fechaVenc > limiteRiesgo) return
        if (
          !masAntiguaPorCliente[cuota.clienteId] ||
          fechaVenc < masAntiguaPorCliente[cuota.clienteId].fechaVencimiento
        ) {
          masAntiguaPorCliente[cuota.clienteId] = {
            clienteId: cuota.clienteId,
            comisionistaId: cuota.comisionistaId,
            fechaVencimiento: fechaVenc,
          }
        }
      })

      const clienteIdsRiesgo = Object.keys(masAntiguaPorCliente)
      const datosClientes = {}
      await Promise.all(
        clienteIdsRiesgo.map(async (id) => {
          const snap = await getDoc(doc(db, 'clientes', id))
          if (snap.exists()) datosClientes[id] = snap.data()
        })
      )

      setRiesgosos(
        clienteIdsRiesgo.map((id) => {
          const info = masAntiguaPorCliente[id]
          const meses = Math.floor((hoy - info.fechaVencimiento) / (1000 * 60 * 60 * 24 * 30))
          return {
            clienteId: id,
            nombre: datosClientes[id]?.nombre || 'Cliente',
            dni: datosClientes[id]?.dni || '',
            comisionistaNombre: nombresComisionista[info.comisionistaId] || 'Comisionista',
            mesesRetraso: meses,
            fechaVencimiento: info.fechaVencimiento,
          }
        }).sort((a, b) => b.mesesRetraso - a.mesesRetraso)
      )
    } catch (err) {
      console.error('[TabReportesCaja]', err)
      setErrorCarga(
        err.code === 'permission-denied'
          ? 'No tienes permiso para ver los reportes.'
          : 'Ocurrio un error al cargar el resumen.'
      )
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => { cargar() }, [])

  function seleccionGrupo(grupo){return grupo.detalle.filter(p=>(seleccionComisiones[grupo.key]||[]).includes(p.id))}
  function elegirComision(grupo,id){
    setSeleccionComisiones(prev=>{const s=new Set(prev[grupo.key]||[]);if(s.has(id))s.delete(id);else s.add(id);return {...prev,[grupo.key]:[...s]}})
  }
  async function handleMarcarPagada(grupo,ids){
    if(procesandoComision)return
    const detalle=grupo.detalle.filter(p=>ids.includes(p.id))
    if(!detalle.length)return
    const total=detalle.reduce((s,p)=>s+p.comision,0)
    if(!window.confirm('¿Confirmas que ya pagaste '+dinero(total)+' por '+detalle.length+' préstamo(s) a '+grupo.comisionistaNombre+'?'))return
    setProcesandoComision(grupo.key)
    setAvisoComision('')
    try {
      await marcarComisionesComoPagadas(detalle.map(p=>p.id))
      setSeleccionComisiones(prev=>({...prev,[grupo.key]:[]}))
      await cargar()
      setAvisoComision('Pago registrado: '+dinero(total)+' · '+detalle.length+' préstamo(s).')
    } catch(err){console.error('[Comisiones]',err);setAvisoComision('No se pudo registrar el pago. Revisa los permisos o vuelve a intentar.')}
    finally{setProcesandoComision(null)}
  }
  async function handleDeshacerPago(grupo,ids){
    if(procesandoComision)return
    const detalle=grupo.detalle.filter(p=>ids.includes(p.id))
    if(!detalle.length||!window.confirm('¿Deshacer el registro de pago de '+detalle.length+' comisión(es)? No se devuelve dinero automáticamente.'))return
    setProcesandoComision(grupo.key)
    setAvisoComision('')
    try{await deshacerPagoComision(detalle.map(p=>p.id));await cargar();setAvisoComision('Registro de pago revertido.')}
    catch(err){console.error('[Comisiones]',err);setAvisoComision('No se pudo revertir el pago.')}
    finally{setProcesandoComision(null)}
  }

  // Estadísticas del mes seleccionado, calculadas sobre los datos ya cargados
  const statsMes = calcularMes(
    rawData.prestamos,
    rawData.cuotasPagadas,
    mesSeleccionado.year,
    mesSeleccionado.month
  )

  const esMesActual =
    mesSeleccionado.year === hoy.getFullYear() &&
    mesSeleccionado.month === hoy.getMonth()

  function irMesAnterior() {
    setMesSeleccionado(({ year, month }) =>
      month === 0 ? { year: year - 1, month: 11 } : { year, month: month - 1 }
    )
  }

  function irMesSiguiente() {
    if (esMesActual) return
    setMesSeleccionado(({ year, month }) =>
      month === 11 ? { year: year + 1, month: 0 } : { year, month: month + 1 }
    )
  }

  if (cargando) return <p className="text-center text-ink-soft py-10">Cargando...</p>

  if (errorCarga) {
    return (
      <div className="rounded-2xl border border-danger/30 bg-danger-soft p-5 text-center">
        <p className="text-danger font-medium">{errorCarga}</p>
      </div>
    )
  }

  const labelMes = new Date(mesSeleccionado.year, mesSeleccionado.month, 1)
    .toLocaleDateString('es-PE', { month: 'long', year: 'numeric' })
  const labelMesMayus = labelMes.charAt(0).toUpperCase() + labelMes.slice(1)

  return (
    <div className="space-y-6">
      {vista!=='resumen'&&<button type="button" onClick={()=>setVista('resumen')} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-semibold text-brand">← Centro financiero</button>}
      {(vista==='resumen'||vista==='movimientos'||vista==='rendimiento'||vista==='rentabilidad'||vista==='reportes')&&<CentroFinanciero datos={rawData} vista={vista} setVista={setVista} periodo={periodo} setPeriodo={setPeriodo} mes={mesSeleccionado} labelMes={labelMesMayus} anterior={irMesAnterior} siguiente={irMesSiguiente} esMesActual={esMesActual} filtro={filtroComisionista} setFiltro={setFiltroComisionista} metodo={filtroMetodo} setMetodo={setFiltroMetodo} limite={limite} setLimite={setLimite} riesgosos={riesgosos.length} comisiones={comisiones} actualizar={cargar}/>}
      {vista==='comision'&&<section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-xl font-extrabold text-ink">Pago de comisiones</h2><p className="text-xs text-ink-soft">Selecciona los préstamos que deseas liquidar. Registra el pago después de entregar el dinero.</p></div><BotonExportarExcel nombreArchivo="comisiones_comisionistas" nombreHoja="Comisiones" label="Excel" columnas={[{header:'Comisionista',key:'comisionistaNombre',width:25},{header:'Cliente',key:'nombre',width:25},{header:'Préstamo',key:'numero',width:20},{header:'Capital',key:'capital',width:15},{header:'Comisión',key:'comision',width:15},{header:'Estado',key:'estado',width:15},{header:'Fecha programada',key:'fechaPagoTexto',width:20},{header:'Pago registrado',key:'pagadaTexto',width:20}]} filas={[...comisiones.map(g=>({...g,estado:'Pendiente'})),...comisionesPagadas.map(g=>({...g,estado:'Pagada'}))].flatMap(g=>g.detalle.map(p=>({...p,comisionistaNombre:g.comisionistaNombre,estado:g.estado,fechaPagoTexto:formatFecha(g.fechaPago),pagadaTexto:formatFecha(p.pagadaEn)})))}/></div>
        <div className="grid grid-cols-2 gap-3"><div className="rounded-xl bg-brand p-4 text-white"><p className="text-xs text-white/80">Pendiente de liquidar</p><p className="money text-xl font-extrabold">{dinero(comisiones.reduce((s,g)=>s+g.total,0))}</p><p className="text-xs">{comisiones.reduce((s,g)=>s+g.cantidad,0)} comisiones</p></div><div className="rounded-xl border border-line bg-surface p-4"><p className="text-xs text-ink-soft">Pagado histórico</p><p className="money text-xl font-extrabold text-success">{dinero(comisionesPagadas.reduce((s,g)=>s+g.total,0))}</p><p className="text-xs text-ink-soft">{comisionesPagadas.reduce((s,g)=>s+g.cantidad,0)} comisiones</p></div></div>
        {comisionesSinResponsable>0&&<p role="status" className="rounded-lg border border-line p-3 text-sm text-ink-soft">{comisionesSinResponsable} registro(s) de comisión sin comisionista identificado, excluidos del pago hasta revisar su responsable.</p>}
        {avisoComision&&<p role="status" className="rounded-xl border border-line bg-surface p-3 text-sm">{avisoComision}</p>}
        {!comisiones.length&&<p className="rounded-xl border border-dashed border-line p-5 text-center text-sm text-ink-soft">No hay comisiones pendientes.</p>}
        {comisiones.map(g=>{const elegidas=seleccionGrupo(g);const todas=elegidas.length===g.detalle.length;return <section key={g.key} className="overflow-hidden rounded-2xl border border-line bg-surface">
          <header className="flex items-center justify-between gap-2 bg-brand-soft p-4"><div><h3 className="font-bold text-brand">{g.comisionistaNombre}</h3><p className="text-xs text-ink-soft">{etiquetaCorte(g.corte)} · Pago programado: {formatFecha(g.fechaPago)}</p><p className="text-xs text-ink-soft">{g.cantidad} pendientes</p></div><p className="money font-extrabold text-brand">{dinero(g.total)}</p></header>
          <label className="flex items-center gap-2 border-b border-line p-3 text-sm font-semibold"><input type="checkbox" checked={todas} disabled={!!procesandoComision} onChange={()=>setSeleccionComisiones(prev=>({...prev,[g.key]:todas?[]:g.prestamoIds}))} className="h-5 w-5 accent-brand"/>Seleccionar todos</label>
          <div className="divide-y divide-line">{g.detalle.map(p=><div key={p.id} className="flex flex-wrap items-center gap-3 p-3"><input type="checkbox" aria-label={'Seleccionar comisión de '+p.nombre+' '+p.numero} checked={elegidas.some(x=>x.id===p.id)} disabled={!!procesandoComision} onChange={()=>elegirComision(g,p.id)} className="h-5 w-5 shrink-0 accent-brand"/><div className="min-w-0 flex-1"><p className="break-words text-sm font-bold">{p.nombre}</p><p className="text-xs font-semibold text-brand">Préstamo {p.numero}</p><p className="text-xs text-ink-soft">Capital: {dinero(p.capital)}</p>{p.clienteId&&<Link to={'/clientes/'+p.clienteId+'?seccion=prestamos'} className="text-xs font-semibold text-brand underline">Ver préstamos</Link>}</div><div className="text-right"><p className="money font-bold text-success">{dinero(p.comision)}</p><button type="button" disabled={!!procesandoComision} onClick={()=>handleMarcarPagada(g,[p.id])} className="mt-1 rounded-lg border border-brand/30 px-3 py-1.5 text-xs font-bold text-brand disabled:opacity-50">Pagar esta</button></div></div>)}</div>
          <footer className="space-y-2 border-t border-line p-3"><div className="flex justify-between text-sm"><span>{elegidas.length} seleccionadas</span><strong className="money">{dinero(elegidas.reduce((s,p)=>s+p.comision,0))}</strong></div><div className="flex flex-wrap gap-2"><button type="button" disabled={!elegidas.length||!!procesandoComision} onClick={()=>handleMarcarPagada(g,elegidas.map(p=>p.id))} className="flex-1 rounded-lg bg-brand px-3 py-3 text-xs font-bold text-white disabled:opacity-40">Pagar seleccionadas</button><button type="button" disabled={!!procesandoComision} onClick={()=>handleMarcarPagada(g,g.prestamoIds)} className="flex-1 rounded-lg border border-brand px-3 py-3 text-xs font-bold text-brand disabled:opacity-40">Pagar todas · {dinero(g.total)}</button></div></footer>
        </section>})}
        <button type="button" onClick={()=>setVerHistorialComisiones(v=>!v)} className="w-full rounded-xl border border-line bg-surface p-3 text-sm font-bold text-brand">{verHistorialComisiones?'Ocultar':'Ver'} historial de comisiones pagadas ({comisionesPagadas.reduce((s,g)=>s+g.cantidad,0)})</button>
        {verHistorialComisiones&&<div className="space-y-3">{comisionesPagadas.map(g=><section key={g.key} className="rounded-xl border border-line bg-surface p-3"><div className="flex justify-between gap-2"><h3 className="font-bold">{g.comisionistaNombre}</h3><strong className="money text-success">{dinero(g.total)}</strong></div><p className="text-xs text-ink-soft">{etiquetaCorte(g.corte)} · {formatFecha(g.fechaPago)}</p><div className="mt-2 divide-y divide-line">{g.detalle.map(p=><div key={p.id} className="flex items-center justify-between gap-2 py-3"><div className="min-w-0"><p className="break-words text-sm font-semibold">{p.nombre}</p><p className="text-xs text-ink-soft">Préstamo {p.numero} · {formatFecha(p.pagadaEn)}</p></div><div className="text-right"><p className="money text-sm font-bold text-success">{dinero(p.comision)}</p><button type="button" disabled={!!procesandoComision} onClick={()=>handleDeshacerPago(g,[p.id])} className="text-xs text-ink-soft underline disabled:opacity-40">Deshacer</button></div></div>)}</div></section>)}{!comisionesPagadas.length&&<p className="text-sm text-ink-soft">Sin pagos registrados.</p>}</div>}
      </section>}

      {vista === 'riesgosos' && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">
              Clientes riesgosos (+{MESES_RIESGO} meses de retraso)
            </h2>
            <BotonExportarExcel
              nombreArchivo="clientes_riesgosos"
              nombreHoja="Riesgosos"
              label="Excel"
              columnas={[
                { header: 'Cliente', key: 'nombre', width: 25 },
                { header: 'DNI', key: 'dni', width: 14 },
                { header: 'Comisionista', key: 'comisionistaNombre', width: 25 },
                { header: 'Meses de retraso', key: 'mesesRetraso', width: 16 },
                { header: 'Cuota vencida desde', key: 'fechaTexto', width: 18 },
              ]}
              filas={riesgosos.map((r) => ({ ...r, fechaTexto: formatFecha(r.fechaVencimiento) }))}
            />
          </div>

          {riesgosos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-ink-soft">
              No hay clientes con mas de {MESES_RIESGO} meses de retraso.
            </div>
          ) : (
            <ul className="space-y-2">
              {riesgosos.map((r) => (
                <li key={r.clienteId} className="rounded-2xl border border-danger/30 bg-danger-soft p-4">
                  <div className="flex items-center justify-between">
                    <p className="font-medium text-ink">{r.nombre}</p>
                    <span className="text-xs font-semibold text-danger">{r.mesesRetraso} meses</span>
                  </div>
                  <p className="mt-1 text-xs text-ink-soft">
                    DNI {r.dni} · Comisionista: {r.comisionistaNombre}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

// ── Helpers de cálculo ──────────────────────────────────────────────

function calcularMes(prestamos, cuotasPagadas, year, month) {
  const inicio = new Date(year, month, 1)
  const fin = new Date(year, month + 1, 1)

  const prestamosDelMes = prestamos.filter((p) => {
    const f = aFechaJS(p.creadoEn)
    return f && f >= inicio && f < fin
  })
  const cuotasDelMes = cuotasPagadas.filter((c) => {
    const f = aFechaJS(c.fechaAprobacion)
    return f && f >= inicio && f < fin
  })

  return {
    prestadoMes: prestamosDelMes.reduce((acc, p) => acc + (p.montoPrestado || 0), 0),
    prestamosNuevos: prestamosDelMes.length,
    cobradoMes: cuotasDelMes.reduce((acc, c) => acc + (c.monto || 0), 0),
    cuotasCobradas: cuotasDelMes.length,
  }
}

function sumarEnRango(items, campoFecha, desde, hasta, campoMonto) {
  return items.reduce((acc, item) => {
    const f = aFechaJS(item[campoFecha])
    if (!f) return acc
    if (f < desde) return acc
    if (hasta && f >= hasta) return acc
    return acc + (item[campoMonto] || 0)
  }, 0)
}

function contarEnRango(items, campoFecha, desde, hasta) {
  return items.filter((item) => {
    const f = aFechaJS(item[campoFecha])
    if (!f) return false
    if (f < desde) return false
    if (hasta && f >= hasta) return false
    return true
  }).length
}

function aFechaJS(valor) {
  if (!valor) return null
  return valor.toDate ? valor.toDate() : new Date(valor)
}

function formatFecha(fecha) {
  const d = aFechaJS(fecha)
  if (!d) return '—'
  return d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' })
}

// ── Componentes visuales ────────────────────────────────────────────

function Tarjeta({ label, valor, sub, color, bg = 'bg-surface border-line' }) {
  return (
    <div className={`rounded-2xl border p-4 ${bg}`}>
      <p className="text-xs text-ink-soft">{label}</p>
      <p className={`money mt-1 text-xl font-bold ${color}`}>S/ {valor.toFixed(2)}</p>
      {sub && <p className="mt-0.5 text-xs text-ink-soft">{sub}</p>}
    </div>
  )
}

function FilaMetodo({ emoji, label, valor }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm text-ink-soft">{emoji} {label}</span>
      <span className="money text-sm font-semibold text-ink">S/ {valor.toFixed(2)}</span>
    </div>
  )
}

const dinero=n=>new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(n)
const diaLima=v=>{const d=aFechaJS(v);return d&&Number.isFinite(d.getTime())?new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(d):''}
const suma=(arr,k)=>arr.reduce((s,x)=>s+(Number(x[k])||0),0)
function CentroFinanciero({datos,vista,setVista,periodo,setPeriodo,mes,labelMes,anterior,siguiente,esMesActual,filtro,setFiltro,metodo,setMetodo,limite,setLimite,riesgosos,comisiones,actualizar}){
  const hoy=diaLima(new Date())
  const mesClave=mes.year+'-'+String(mes.month+1).padStart(2,'0')
  const enPeriodo=v=>periodo==='total'||(periodo==='hoy'?diaLima(v)===hoy:diaLima(v).startsWith(mesClave))
  const propios=x=>!filtro||x.comisionistaId===filtro
  const prestamos=datos.prestamos.filter(propios)
  const aprobados=prestamos.filter(p=>enPeriodo(p.fechaAprobacionCredito||p.creadoEn))
  const cuotas=datos.cuotasPagadas.filter(propios).filter(q=>enPeriodo(q.fechaAprobacion))
  const intereses=(datos.recalendarizaciones||[]).filter(propios).filter(r=>enPeriodo(r.fechaAprobacion))
  const desembolsos=aprobados.map(p=>({...p,importe:p.prestamoOrigenId?(p.montoEntregadoNuevo==null?null:Number(p.montoEntregadoNuevo)):Number(p.montoPrestado||0)}))
  const faltaDesembolso=desembolsos.some(p=>p.importe===null)
  const cobrado=suma(cuotas,'monto'),interes=suma(intereses,'montoInteresPagado'),prestado=suma(desembolsos,'importe')
  const pendiente=(datos.pendientes||[]).filter(propios)
  const vencido=pendiente.filter(q=>diaLima(q.fechaVencimiento)&&diaLima(q.fechaVencimiento)<hoy).reduce((s,q)=>s+Math.max(0,Number(q.monto||0)-Number(q.montoPagado||0)),0)
  const nombres=datos.nombresComisionista||{}
  const ids=[...new Set(datos.prestamos.map(p=>p.comisionistaId).filter(Boolean))]
  const nombre=id=>nombres[id]||'Maestro / cartera propia'
  const filas=[...desembolsos.map(p=>({tipo:'Desembolso registrado',fecha:p.fechaAprobacionCredito||p.creadoEn,importe:p.importe,comisionistaId:p.comisionistaId,prestamoId:p.id,metodo:'—'})),...cuotas.map(q=>({tipo:'Cuota completada',fecha:q.fechaAprobacion,importe:q.monto,comisionistaId:q.comisionistaId,prestamoId:q.prestamoId,metodo:q.metodoPago||'No registrado'})),...intereses.map(r=>({tipo:'Interés por recalendarización',fecha:r.fechaAprobacion,importe:r.montoInteresPagado,comisionistaId:r.comisionistaId,prestamoId:r.prestamoId,metodo:r.metodoPago||'No registrado'}))].filter(r=>metodo==='todos'||r.metodo===metodo).sort((a,b)=>(aFechaJS(b.fecha)?.getTime()||0)-(aFechaJS(a.fecha)?.getTime()||0))
  const modulos=[['movimientos','↔','Movimientos registrados','Desembolsos, cuotas e intereses'],['comision','👥','Comisiones','Liquidaciones pendientes'],['riesgosos','⚠','Cartera en riesgo','Clientes con más de 4 meses de atraso'],['rendimiento','▥','Por comisionista','Comparar actividad de las carteras'],['rentabilidad','%','Intereses y seguros','Importes registrados y límites del cálculo'],['reportes','▤','Reportes','Exportar movimientos en Excel o imprimir']]
  return <div className="space-y-4">
    <header className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-widest text-brand">Préstamos Jhairo</p><h2 className="text-xl font-extrabold text-ink">{vista==='resumen'?'Centro financiero':modulos.find(m=>m[0]===vista)?.[2]}</h2></div><button type="button" onClick={actualizar} className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-brand">Actualizar</button></header>
    <div className="flex gap-1 rounded-xl border border-line bg-surface p-1">{[['hoy','Hoy'],['mes','Por mes'],['total','Histórico']].map(([id,label])=><button type="button" key={id} aria-pressed={periodo===id} onClick={()=>{setPeriodo(id);setLimite(30)}} className={'flex-1 rounded-lg py-2 text-xs font-bold '+(periodo===id?'bg-brand text-white':'text-ink-soft')}>{label}</button>)}</div>
    {periodo==='mes'&&<div className="flex items-center justify-between rounded-xl border border-line bg-surface p-2"><button type="button" aria-label="Mes anterior" onClick={anterior} className="px-3 py-2">‹</button><span className="text-sm font-bold">{labelMes}</span><button type="button" aria-label="Mes siguiente" disabled={esMesActual} onClick={siguiente} className="px-3 py-2 disabled:opacity-30">›</button></div>}
    <select aria-label="Filtrar comisionista" value={filtro} onChange={e=>{setFiltro(e.target.value);setLimite(30)}} className="w-full rounded-xl border border-line bg-surface p-3 text-sm"><option value="">Toda la cartera</option>{ids.map(id=><option key={id} value={id}>{nombre(id)}</option>)}</select>
    {vista==='resumen'&&<>
      <div className="rounded-2xl bg-brand p-4 text-white"><p className="text-xs font-bold uppercase tracking-wider text-white/80">Cuotas completadas · importe registrado</p><p className="money mt-1 text-3xl font-extrabold">{dinero(cobrado)}</p><p className="text-xs text-white/80">{cuotas.length} cuotas</p><div className="mt-3 border-t border-white/20 pt-3"><p className="text-xs text-white/80">Desembolsos registrados</p><p className="money text-xl font-bold">{faltaDesembolso?'Incompleto':dinero(prestado)}</p><p className="text-xs text-white/80">{aprobados.length} préstamos aprobados</p></div></div>
      <div className="rounded-xl border border-line bg-surface p-4 space-y-3"><h3 className="font-bold">Indicadores</h3><FilaMetodo emoji="%" label="Interés por recalendarización" valor={interes}/><FilaMetodo emoji="⚠" label="Saldo vencido pendiente actual" valor={vencido}/><p className="text-xs text-ink-soft">El saldo vencido corresponde a hoy, independientemente del período elegido. Los abonos antiguos no tienen un historial individual completo; estos importes no equivalen al saldo de caja ni a la ganancia.</p></div>
      <Link to="/conciliacion" className="flex items-center justify-between rounded-xl border border-gold/30 bg-gold-soft p-4"><div><p className="font-bold text-gold">Conciliación de caja</p><p className="text-xs text-ink-soft">Revisar cobros por verificar</p></div><span>›</span></Link>
      <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">{modulos.map(([id,icon,titulo,sub])=><button type="button" key={id} onClick={()=>{setVista(id);setLimite(30);setMetodo('todos')}} className="flex w-full items-center gap-3 p-4 text-left"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-paper text-lg text-brand">{icon}</span><span className="min-w-0 flex-1"><span className="block text-sm font-bold">{titulo}</span><span className="block text-xs text-ink-soft">{sub}</span></span><span className="text-xs text-brand">{id==='riesgosos'?riesgosos:id==='comision'?comisiones.length:''} ›</span></button>)}</div>
    </>}
    {vista==='rentabilidad'&&<div className="rounded-2xl border border-line bg-surface p-4 space-y-4"><FilaMetodo emoji="%" label="Interés de recalendarizaciones aprobado" valor={interes}/><FilaMetodo emoji="·" label="Interés pactado en préstamos aprobados" valor={suma(aprobados,'montoInteres')}/><FilaMetodo emoji="·" label="Seguro pactado" valor={suma(aprobados,'montoSeguro')}/><p className="text-xs text-ink-soft">Los intereses y seguros pactados no son necesariamente cobrados. No se calcula ganancia neta hasta contar con movimientos de abonos, capital, intereses y gastos completos.</p></div>}
    {vista==='rendimiento'&&<div className="space-y-3">{ids.filter(id=>!filtro||id===filtro).map(id=>{const d=desembolsos.filter(p=>p.comisionistaId===id),q=cuotas.filter(p=>p.comisionistaId===id);return <section key={id} className="rounded-xl border border-line bg-surface p-4 space-y-2"><h3 className="font-bold">{nombre(id)}</h3><p className="text-xs text-ink-soft">{d.length} préstamos · {q.length} cuotas completadas</p><div className="grid grid-cols-2 gap-2"><div><p className="text-xs text-ink-soft">Desembolso registrado</p><p className="font-bold text-brand">{d.some(p=>p.importe===null)?'Incompleto':dinero(suma(d,'importe'))}</p></div><div><p className="text-xs text-ink-soft">Cuotas completadas</p><p className="font-bold text-success">{dinero(suma(q,'monto'))}</p></div></div></section>})}</div>}
    {(vista==='movimientos'||vista==='reportes')&&<><div className="rounded-xl border border-line bg-surface p-3 space-y-3"><label className="block text-xs text-ink-soft">Medio de pago<select value={metodo} onChange={e=>{setMetodo(e.target.value);setLimite(30)}} className="mt-1 w-full rounded-lg border border-line bg-paper p-2"><option value="todos">Todos</option><option value={METODO_PAGO.YAPE}>Yape</option><option value={METODO_PAGO.EFECTIVO}>Efectivo</option></select></label><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs">{filas.length} registros</p><BotonExportarExcel nombreArchivo="movimientos_registrados" nombreHoja="Movimientos" label="Excel" columnas={[{header:'Tipo',key:'tipo',width:32},{header:'Fecha',key:'fechaTexto',width:15},{header:'Importe registrado',key:'importe',width:20},{header:'Comisionista',key:'nombre',width:25},{header:'Método registrado',key:'metodo',width:18}]} filas={filas.map(r=>({...r,fechaTexto:diaLima(r.fecha),nombre:nombre(r.comisionistaId)}))}/><button type="button" onClick={()=>window.print()} className="rounded-lg border border-line px-3 py-2 text-xs font-semibold">Imprimir / PDF</button></div><p className="text-xs text-ink-soft">Registro de cuotas completadas (no de cada abono), desembolsos e intereses de recalendarización. El método mostrado es el último registrado en la cuota, no necesariamente el de todos los abonos.</p></div><div className="divide-y divide-line rounded-xl border border-line bg-surface">{filas.slice(0,limite).map((r,i)=><div key={i} className="flex items-center justify-between gap-2 p-3"><div className="min-w-0"><p className="text-sm font-semibold">{r.tipo}</p><p className="text-xs text-ink-soft">{diaLima(r.fecha)||'Sin fecha'} · {nombre(r.comisionistaId)}</p><p className="text-xs text-ink-soft">{r.metodo}</p></div><span className={'money text-sm font-bold '+(r.tipo==='Desembolso registrado'?'text-ink':'text-success')}>{r.importe==null?'Sin dato':dinero(Number(r.importe))}</span></div>)}{!filas.length&&<p className="p-4 text-center text-xs text-ink-soft">No hay registros para este filtro.</p>}</div>{filas.length>limite&&<button type="button" onClick={()=>setLimite(n=>n+30)} className="w-full rounded-xl border border-line bg-surface p-3 text-sm font-bold text-brand">Ver más</button>}</>}
  </div>
}
