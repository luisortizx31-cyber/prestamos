import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  writeBatch,
  serverTimestamp,
  increment,
} from 'firebase/firestore'
import { db } from '../config/firebase'
import { ESTADO_CUOTA, ESTADO_SOLICITUD, TIPO_CUOTA } from '../models/prestamo'
import { existeCodigoYape, CodigoYapeDuplicadoError, METODO_PAGO } from './yapeValidationService'

export const DIAS_POR_TIPO_CUOTA = {
  [TIPO_CUOTA.SEMANAL]: 7,
  [TIPO_CUOTA.QUINCENAL]: 15,
  [TIPO_CUOTA.MENSUAL]: 30,
}

// Se comparte entre la vista previa y la aprobación. Lima no usa horario de verano.
export function fechaRecalendarizada(fecha, tipoCuota) {
  const dias = DIAS_POR_TIPO_CUOTA[tipoCuota]
  if (!fecha || !dias) return null
  const base = fecha?.toDate ? fecha.toDate() : new Date(typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha + 'T00:00:00-05:00' : fecha)
  if (!Number.isFinite(base.getTime())) return null
  const nueva = new Date(base)
  nueva.setUTCDate(nueva.getUTCDate() + dias)
  return nueva
}

/**
 * "Solo interes" / recalendarizacion: el cliente no puede pagar la
 * cuota completa esta vez, pero paga el interes del prestamo
 * (prestamo.montoInteres, ya calculado al crear el credito) para
 * "comprar" un periodo mas de plazo.
 *
 * FLUJO EN DOS PASOS, igual que un cobro normal (conciliacionService.js):
 * el comisionista SOLO deja la solicitud "pendiente" — el cronograma NO
 * se toca todavia. Recien cuando el Maestro la aprueba (ver
 * aprobarRecalendarizacion) se corren las fechas. Esto le da al Maestro
 * la misma oportunidad de revisar/rechazar que tiene con cualquier otro
 * cobro, y evita que un comisionista mueva el cronograma sin
 * autorizacion.
 *
 * @param {object} params
 * @param {string} params.prestamoId
 * @param {string} params.clienteId
 * @param {string} params.comisionistaId  dueño del cliente (no necesariamente quien registra, ver DetalleCliente.jsx)
 * @param {string} params.metodoPago      METODO_PAGO.YAPE | METODO_PAGO.EFECTIVO
 * @param {string} [params.codigoYape]    obligatorio si metodoPago es YAPE
 * @returns {Promise<{monto: number}>}
 */
export async function solicitarRecalendarizacion({
  prestamoId,
  clienteId,
  comisionistaId,
  metodoPago,
  codigoYape,
  vistaPrevia,
}) {
  const prestamoRef = doc(db, 'prestamos', prestamoId)
  const prestamoSnap = await getDoc(prestamoRef)
  if (!prestamoSnap.exists()) {
    throw new Error('El prestamo no existe.')
  }
  const prestamo = prestamoSnap.data()

  if (!DIAS_POR_TIPO_CUOTA[prestamo.tipoCuota]) {
    throw new Error('Este tipo de prestamo (fecha unica) no admite recalendarizacion.')
  }

  const montoInteres = prestamo.montoInteres || 0
  if (montoInteres <= 0) {
    throw new Error('Este prestamo no tiene un monto de interes valido.')
  }

  const codigo = metodoPago === METODO_PAGO.YAPE ? (codigoYape || '').trim() : null
  if (metodoPago === METODO_PAGO.YAPE) {
    if (!codigo) throw new Error('Falta el codigo de operacion Yape.')
    const yaExiste = await existeCodigoYape(codigo)
    if (yaExiste) throw new CodigoYapeDuplicadoError(codigo)
  }

  // El where() sobre comisionistaId es obligatorio para que la Security
  // Rule de "list" autorice la consulta al comisionista (misma
  // necesidad que en cuotasService.listarCuotasDePrestamo) — sin el,
  // Firestore no puede garantizar que TODOS los resultados le
  // pertenezcan, y rechaza la consulta completa con permission-denied.
  const cuotasSnap = await getDocs(
    query(
      collection(prestamoRef, 'cuotas'),
      where('estado', '==', ESTADO_CUOTA.PENDIENTE),
      where('comisionistaId', '==', comisionistaId)
    )
  )
  if (cuotasSnap.empty) {
    throw new Error('Este prestamo no tiene cuotas pendientes para recalendarizar.')
  }
  const cuotaActual = cuotasSnap.docs.sort((a, b) => a.data().numero - b.data().numero)[0]

  // No registrar una solicitud para una cuota o fecha distinta de la mostrada.
  const datosCuota = cuotaActual.data()
  const nuevaFecha = fechaRecalendarizada(datosCuota.fechaVencimiento, prestamo.tipoCuota)
  if (!nuevaFecha) throw new Error('No se pudo verificar el nuevo vencimiento de la cuota.')
  if (vistaPrevia && (vistaPrevia.cuotaId !== cuotaActual.id || vistaPrevia.nuevaFecha !== nuevaFecha.getTime() || vistaPrevia.monto !== Number(montoInteres) || vistaPrevia.tipoCuota !== prestamo.tipoCuota)) {
    throw new Error('La cuota o sus condiciones cambiaron. Cierra esta ventana y vuelve a abrir la recalendarización.')
  }

  if (cuotasSnap.docs.some(d => d.data().recalendarizacionPendiente)) {
    throw new Error('Ya hay una recalendarizacion de este prestamo esperando aprobacion.')
  }

  const batch = writeBatch(db)

  const recalRef = doc(collection(db, 'recalendarizaciones'))
  batch.set(recalRef, {
    prestamoId,
    clienteId,
    comisionistaId,
    cuotaId: cuotaActual.id,
    montoInteresPagado: montoInteres,
    metodoPago,
    codigoYape: codigo,
    estado: ESTADO_SOLICITUD.PENDIENTE,
    creadoEn: serverTimestamp(),
  })

  // Marca la cuota como "en revision" para que la UI no deje mandar
  // otra solicitud encima mientras el Maestro no resuelva esta.
  batch.update(cuotaActual.ref, {
    recalendarizacionPendiente: true,
    recalendarizacionId: recalRef.id,
  })

  if (metodoPago === METODO_PAGO.YAPE) {
    batch.set(doc(db, 'codigos_yape_registrados', codigo), {
      codigoYape: codigo,
      prestamoId,
      comisionistaId,
      monto: montoInteres,
      tipo: 'solo_interes',
      fechaRegistro: serverTimestamp(),
    })
  }

  await batch.commit()

  return { monto: montoInteres }
}

/**
 * El Maestro aprueba la recalendarizacion: recien aqui se corren todas
 * las cuotas pendientes del prestamo un periodo (7/15/30 dias segun
 * tipoCuota), y la cuota que motivo el pedido queda marcada
 * "recalendarizada" (puesta al dia, sin contar como pagada).
 */
export async function aprobarRecalendarizacion(recalId) {
  const recalRef = doc(db, 'recalendarizaciones', recalId)
  const recalSnap = await getDoc(recalRef)
  if (!recalSnap.exists()) throw new Error('La recalendarizacion no existe.')
  const recal = recalSnap.data()

  const prestamoRef = doc(db, 'prestamos', recal.prestamoId)
  const prestamoSnap = await getDoc(prestamoRef)
  if (!prestamoSnap.exists()) throw new Error('El prestamo no existe.')
  const prestamo = prestamoSnap.data()

  const diasDesplazar = DIAS_POR_TIPO_CUOTA[prestamo.tipoCuota]
  if (!diasDesplazar) throw new Error('Este tipo de prestamo no admite recalendarizacion.')

  // El Maestro tiene list() sin filtro (ver Security Rules), asi que
  // aqui si se puede traer TODAS las cuotas pendientes del prestamo.
  const cuotasSnap = await getDocs(
    query(collection(prestamoRef, 'cuotas'), where('estado', '==', ESTADO_CUOTA.PENDIENTE))
  )

  const batch = writeBatch(db)

  cuotasSnap.docs.forEach((cuotaDoc) => {
    const datos = cuotaDoc.data()
    const nuevaFecha = fechaRecalendarizada(datos.fechaVencimiento, prestamo.tipoCuota)
    if (!nuevaFecha) throw new Error('Hay una cuota con fecha de vencimiento no válida.')
    batch.update(cuotaDoc.ref, { fechaVencimiento: nuevaFecha, ...(!datos.fechaVencimientoOriginal&&!prestamo.vecesRecalendarizado?{fechaVencimientoOriginal:datos.fechaVencimiento}:{}) })
  })

  batch.update(doc(db, 'prestamos', recal.prestamoId, 'cuotas', recal.cuotaId), {
    recalendarizada: true,
    recalendarizacionPendiente: false,
    fechaRecalendarizacion: serverTimestamp(),
  })

  batch.update(prestamoRef, {
    vecesRecalendarizado: increment(1),
  })

  batch.update(recalRef, {
    estado: ESTADO_SOLICITUD.APROBADO,
    cuotasDesplazadas: cuotasSnap.size,
    diasDesplazados: diasDesplazar,
    fechaAprobacion: serverTimestamp(),
  })

  await batch.commit()
}

/**
 * El Maestro rechaza la recalendarizacion: la cuota vuelve a quedar
 * disponible (se puede cobrar normal o volver a intentar
 * recalendarizar), y se libera el codigo Yape si tenia uno — mismo
 * patron que rechazarCuota() en conciliacionService.js.
 */
export async function rechazarRecalendarizacion(recalId, motivo) {
  const recalRef = doc(db, 'recalendarizaciones', recalId)
  const recalSnap = await getDoc(recalRef)
  if (!recalSnap.exists()) throw new Error('La recalendarizacion no existe.')
  const recal = recalSnap.data()

  const batch = writeBatch(db)

  batch.update(doc(db, 'prestamos', recal.prestamoId, 'cuotas', recal.cuotaId), {
    recalendarizacionPendiente: false,
    recalendarizacionId: null,
  })

  if (recal.codigoYape) {
    batch.delete(doc(db, 'codigos_yape_registrados', recal.codigoYape))
  }

  batch.update(recalRef, {
    estado: ESTADO_SOLICITUD.RECHAZADO,
    motivoRechazo: motivo || 'No especificado',
    fechaRechazo: serverTimestamp(),
  })

  await batch.commit()
}
