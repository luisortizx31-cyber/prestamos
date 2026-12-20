import {
  doc,
  getDoc,
  collection,
  query,
  where,
  getDocsFromServer,
  runTransaction,
  serverTimestamp,
  increment,
} from 'firebase/firestore'
import { resumirCuotasAnteriores, textoCuotas } from '../utils/cuotasAnteriores'
import { db, auth } from '../config/firebase'
import { recalcularEstadoCliente } from './clienteEstadoService'
import { notificarMaestro } from './notificacionesPushService'
import { calcularComisionComisionista, calcularCortePago } from './comisionService'
import { contarPrestamosCompletadosDeCliente } from './prestamosService'
import { METODO_PAGO, ESTADO_CUOTA, solicitudEstaAprobada } from '../models/prestamo'

export class CodigoYapeDuplicadoError extends Error {
  constructor(codigoYape) {
    super(`El codigo de Yape "${codigoYape}" ya fue registrado anteriormente.`)
    this.name = 'CodigoYapeDuplicadoError'
    this.codigoYape = codigoYape
  }
}

export { METODO_PAGO }

// Verificacion rapida para feedback en el formulario (no es la garantia real)
export async function existeCodigoYape(codigoYape) {
  const ref = doc(db, 'codigos_yape_registrados', codigoYape.trim())
  const snap = await getDoc(ref)
  return snap.exists()
}

// Consulta de solo lectura; el where respeta la regla de acceso del comisionista.
export async function consultarCuotasParaAviso(prestamoId, comisionistaId) {
  if(!prestamoId||!comisionistaId)throw new Error('No se pudo identificar el préstamo.')
  const snap=await getDocsFromServer(query(collection(db,'prestamos',prestamoId,'cuotas'),where('comisionistaId','==',comisionistaId)))
  return snap.docs.map(d=>({id:d.id,...d.data()}))
}

const TOLERANCIA_DECIMAL = 0.01

// Decide el rol a partir de la sesión y del perfil persistido, no del formulario.
// Las reglas existentes de Firestore solo permiten al Maestro confirmar pagos.
async function contextoCobro(transaction,prestamoId,clienteId,comisionistaId){
  const uid=auth.currentUser?.uid
  if(!uid)throw new Error('Sesión no válida')
  const [perfil,prestamo]=await Promise.all([transaction.get(doc(db,'usuarios',uid)),transaction.get(doc(db,'prestamos',prestamoId))])
  const rol=perfil.data()
  const p=prestamo.data()
  if(!rol||rol.activo===false||!['master','collector'].includes(rol.role)||!p||p.clienteId!==clienteId||p.comisionistaId!==comisionistaId||p.renovado||!solicitudEstaAprobada(p)||(rol.role!=='master'&&uid!==comisionistaId))throw new Error('Cobro no autorizado')
  return {directo:rol.role==='master',uid,p,ref:prestamo.ref}
}
async function aplicarCobro(transaction,cuotaRef,datos,monto,campos,contexto,clienteId){
  if(!contexto.directo){
    transaction.update(cuotaRef,{...campos,estado:ESTADO_CUOTA.POR_VERIFICAR,montoAbono:monto,fechaPago:serverTimestamp()})
    return
  }
  const acumulado=Math.round(((datos.montoPagado||0)+monto)*100)/100
  const completa=acumulado>=datos.monto-TOLERANCIA_DECIMAL
  const p=contexto.p
  const actualizacion={cuotasPagadas:increment(1)}
  if(completa&&p.totalCuotas>0&&(p.cuotasPagadas||0)+1===p.totalCuotas&&!p.comisionGanada){
    actualizacion.fechaCompletado=serverTimestamp()
    const propietario=p.comisionistaId===contexto.uid?{role:'master'}:p.comisionistaId?(await getDoc(doc(db,'usuarios',p.comisionistaId))).data():null
    if(propietario?.role==='collector'){
      const numero=(await contarPrestamosCompletadosDeCliente(clienteId))+1
      const corte=calcularCortePago(new Date())
      Object.assign(actualizacion,{comisionGanada:calcularComisionComisionista(p.montoPrestado||0,numero),cortePago:corte.corte,fechaPagoComision:corte.fechaPago})
    }
  }
  transaction.update(cuotaRef,completa?{...campos,estado:ESTADO_CUOTA.PAGADO,montoPagado:datos.monto,montoAbono:null,fechaPago:serverTimestamp(),fechaAprobacion:serverTimestamp(),cobradoPorUid:contexto.uid,aprobadoPorUid:contexto.uid}:{estado:ESTADO_CUOTA.PENDIENTE,montoPagado:acumulado,montoAbono:null,metodoPago:null,codigoYape:null,montoEfectivo:null,fechaPago:null,fechaUltimoAbono:serverTimestamp(),cobradoPorUid:contexto.uid,aprobadoPorUid:contexto.uid})
  if(completa)transaction.update(contexto.ref,actualizacion)
}


// Un cliente puede abonar menos del total (cobro parcial), pero nunca
// mas del saldo que realmente le queda a la cuota — eso ya se valida en
// la UI (ModalCobro), pero se repite aqui porque es la ultima garantia
// real antes de escribir en Firestore.
function validarMontoAbono(datosCuota, monto) {
  const saldoPendiente = (datosCuota.monto || 0) - (datosCuota.montoPagado || 0)
  if (!(monto > 0) || monto > saldoPendiente + TOLERANCIA_DECIMAL) {
    throw new Error(`El monto debe ser mayor a 0 y no puede superar el saldo pendiente (S/ ${saldoPendiente.toFixed(2)}).`)
  }
}

/**
 * IMPORTANTE - Flujo en dos pasos (conciliacion de caja):
 * Estas funciones las usa el COMISIONISTA desde la calle. NUNCA marcan
 * la cuota como "pagado" directamente — la dejan en "por_verificar".
 * Solo el Maestro, desde conciliacionService.js, puede confirmar que el
 * dinero llego a caja y mover la cuota a "pagado" (y ahi recien se
 * incrementa el contador cuotasPagadas del prestamo). Esto esta
 * reforzado tambien en las Security Rules, no solo aqui en el cliente.
 */

/**
 * Pago con Yape: atomico, con validacion anti-duplicado. Deja la cuota
 * en estado "por_verificar", a la espera de que el Maestro la apruebe.
 *
 * "monto" es lo que el cliente pago AHORA, que puede ser menor al saldo
 * de la cuota (abono parcial) — ver validarMontoAbono() y
 * conciliacionService.aprobarCuota(), que es quien decide si con esto
 * la cuota queda completa o vuelve a "pendiente" con el resto por cobrar.
 */
export async function registrarPagoConValidacionYape({
  codigoYape,
  prestamoId,
  cuotaId,
  comisionistaId,
  clienteId,
  monto,
}) {
  const codigo = codigoYape.trim()
  const yapeRef = doc(db, 'codigos_yape_registrados', codigo)
  const cuotaRef = doc(db, 'prestamos', prestamoId, 'cuotas', cuotaId)

  const {directo,numero} = await runTransaction(db, async (transaction) => {
    const yapeSnap = await transaction.get(yapeRef)
    if (yapeSnap.exists()) throw new CodigoYapeDuplicadoError(codigo)

    const cuotaSnap = await transaction.get(cuotaRef)
    if (!cuotaSnap.exists()) throw new Error(`La cuota ${cuotaId} no existe.`)
    if (cuotaSnap.data().estado !== ESTADO_CUOTA.PENDIENTE) {
      throw new Error('Esta cuota ya tiene un cobro registrado.')
    }
    validarMontoAbono(cuotaSnap.data(), monto)

    const contexto=await contextoCobro(transaction,prestamoId,clienteId,comisionistaId)
    await aplicarCobro(transaction,cuotaRef,cuotaSnap.data(),monto,{metodoPago:METODO_PAGO.YAPE,codigoYape:codigo,montoEfectivo:null},contexto,clienteId)
    transaction.set(yapeRef,{codigoYape:codigo,prestamoId,cuotaId,comisionistaId,monto,fechaRegistro:serverTimestamp(),registradoPorUid:contexto.uid})
    return {directo:contexto.directo,numero:cuotaSnap.data().numero}
  })

  // Fuera de la transaccion: si falla, no revierte el registro del
  // cobro — la etiqueta del cliente se autocorrige en la proxima visita
  // a su perfil (ver DetalleCliente.jsx).
  try {
    await recalcularEstadoCliente(clienteId, directo?undefined:comisionistaId)
  } catch (err) {
    console.error('[registrarPagoConValidacionYape] No se pudo recalcular estado:', err)
  }

  if(!directo) await notificarCobroPorVerificar(clienteId, monto, prestamoId, comisionistaId, numero)
  return {directo}
}

/**
 * Pago en efectivo: tambien transaccional. Igual que con Yape, deja la
 * cuota en "por_verificar" — el Maestro confirma cuando reciba el
 * efectivo en caja.
 */
export async function registrarPagoEfectivo({
  prestamoId,
  cuotaId,
  comisionistaId,
  clienteId,
  monto,
}) {
  const cuotaRef = doc(db, 'prestamos', prestamoId, 'cuotas', cuotaId)

  const {directo,numero} = await runTransaction(db, async (transaction) => {
    const cuotaSnap = await transaction.get(cuotaRef)
    if (!cuotaSnap.exists()) throw new Error(`La cuota ${cuotaId} no existe.`)
    if (cuotaSnap.data().estado !== ESTADO_CUOTA.PENDIENTE) {
      throw new Error('Esta cuota ya tiene un cobro registrado.')
    }
    validarMontoAbono(cuotaSnap.data(), monto)

    const contexto=await contextoCobro(transaction,prestamoId,clienteId,comisionistaId)
    await aplicarCobro(transaction,cuotaRef,cuotaSnap.data(),monto,{metodoPago:METODO_PAGO.EFECTIVO,codigoYape:null,montoEfectivo:monto,comisionistaId},contexto,clienteId)
    return {directo:contexto.directo,numero:cuotaSnap.data().numero}
  })

  try {
    await recalcularEstadoCliente(clienteId, directo?undefined:comisionistaId)
  } catch (err) {
    console.error('[registrarPagoEfectivo] No se pudo recalcular estado:', err)
  }

  if(!directo) await notificarCobroPorVerificar(clienteId, monto, prestamoId, comisionistaId, numero)
  return {directo}
}

/**
 * Aviso push al Maestro de que hay un cobro nuevo por verificar en
 * Conciliacion de Caja. Fire-and-forget: si falla, no debe tumbar el
 * registro del cobro, que ya quedo confirmado en Firestore arriba.
 */
async function notificarCobroPorVerificar(clienteId, monto, prestamoId, comisionistaId, numero) {
  try {
    const clienteSnap = await getDoc(doc(db, 'clientes', clienteId))
    const nombreCliente = clienteSnap.exists() ? clienteSnap.data().nombre : 'un cliente'
    let resumen=null
    if(Number(numero)>1){
      try{resumen=resumirCuotasAnteriores(await consultarCuotasParaAviso(prestamoId,comisionistaId),numero)}catch(err){console.warn('[notificarCobroPorVerificar] No se verificaron cuotas anteriores:',err)}
    }
    const fueraDeOrden=!!resumen?.pendientes.length
    const lista=n=>textoCuotas(n.slice(0,8))+(n.length>8?' y '+(n.length-8)+' más':'')
    const partes=[`${nombreCliente} · Cuota ${numero??'—'} · S/ ${Number(monto).toFixed(2)}`]
    if(fueraDeOrden)partes.push('Debe cuotas '+lista(resumen.pendientes)+' (S/ '+resumen.saldo.toFixed(2)+')')
    if(resumen?.porVerificar.length)partes.push('Por verificar: '+lista(resumen.porVerificar))
    if(Number(numero)>1&&(!resumen||resumen.incompleto))partes.push('Revisar cuotas anteriores')
    await notificarMaestro({
      title: fueraDeOrden?'⚠️ Cobro fuera de orden':'💰 Cobro por verificar',
      body: partes.join(' · '),
      url: '/conciliacion',
    })
  } catch (err) {
    console.error('[notificarCobroPorVerificar] No se pudo notificar al Maestro:', err)
  }
}
