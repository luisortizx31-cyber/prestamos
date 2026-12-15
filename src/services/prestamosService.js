import {
  collection,
  doc,
  getDoc,
  updateDoc,
  writeBatch,
  runTransaction,
  getDocs,
  query,
  where,
  serverTimestamp,
} from 'firebase/firestore'
import { db, auth } from '../config/firebase'
import { calcularMontos, generarCronograma } from '../utils/calcularCronograma'
import { ESTADO_SOLICITUD } from '../models/prestamo'
import { numeracionPrestamos } from './numeracionPrestamos'
import { notificarMaestro } from './notificacionesPushService'

/**
 * Crea un préstamo y su cronograma de cuotas en una sola escritura por
 * lotes (batch). Un batch no es lo mismo que una transacción (no lee
 * datos para decidir), pero sí garantiza que todas las escrituras se
 * confirman juntas o ninguna lo hace — útil aquí porque un préstamo sin
 * sus cuotas generadas quedaría en un estado inconsistente.
 *
 * @param {object} params
 * @param {string} params.clienteId
 * @param {string} params.comisionistaId
 * @param {number} params.montoPrestado
 * @param {number} params.tasaInteres        porcentaje
 * @param {string} params.tipoCuota           ver TIPO_CUOTA
 * @param {number} [params.numeroCuotas]
 * @param {Date}   params.fechaInicio
 * @param {Date}   [params.fechaEspecifica]
 * @param {string} [params.prestamoOrigenId]  si este prestamo nace de
 *                  una renovacion, el id del prestamo anterior (trazabilidad)
 * @param {number} [params.montoEntregadoNuevo]    solo en renovaciones:
 *                  dinero nuevo entregado al cliente (sin contar la deuda
 *                  anterior consolidada). Es solo trazabilidad/auditoria
 *                  — montoPrestado YA viene con la suma hecha.
 * @param {number} [params.saldoConsolidadoAnterior] solo en renovaciones:
 *                  saldo pendiente del prestamo anterior que se sumo a
 *                  este. Trazabilidad/auditoria.
 */
export async function crearPrestamoConCronograma(params) {
  const {
    clienteId,
    comisionistaId,
    montoPrestado,
    tasaInteres,
    tipoCuota,
    numeroCuotas,
    fechaInicio,
    fechaEspecifica,
    prestamoOrigenId,
    montoEntregadoNuevo,
    saldoConsolidadoAnterior,
    autoAprobar,
    sinSeguro,
  } = params

  // El seguro se calcula con la regla fija del negocio (3% si el
  // prestamo es menor a S/330, tarifa plana de S/10 si es mayor) dentro
  // de calcularMontos(), salvo que se elija "sin seguro" para este
  // prestamo puntual.
  const montos = calcularMontos(montoPrestado, tasaInteres, sinSeguro)
  const cronograma = generarCronograma({
    montoTotalAPagar: montos.montoTotalAPagar,
    montoSeguro: montos.montoSeguro,
    tipoCuota,
    numeroCuotas,
    fechaInicio,
    fechaEspecifica,
  })

  const prestamoRef = doc(collection(db, 'prestamos'))
  const batch = writeBatch(db)

  batch.set(prestamoRef, {
    clienteId,
    comisionistaId,
    tasaInteres,
    tipoCuota,
    fechaInicio,
    ...montos,
    totalCuotas: cronograma.length,
    cuotasPagadas: 0,
    prestamoOrigenId: prestamoOrigenId || null,
    montoEntregadoNuevo: montoEntregadoNuevo ?? null,
    saldoConsolidadoAnterior: saldoConsolidadoAnterior ?? null,
    // Solicitud de credito: el comisionista NO puede cobrar ninguna
    // cuota hasta que el Maestro apruebe (ver Tab "Solicitudes de
    // Credito" / solicitudesCreditoService.js). Se aplica tanto en la
    // UI como en las Security Rules.
    //
    // autoAprobar: cuando el propio Maestro registra el prestamo desde
    // "Mi Cartera" (actuando como su propio comisionista), no tiene
    // sentido que se apruebe a si mismo — queda aprobado de una vez.
    estadoSolicitud: autoAprobar ? ESTADO_SOLICITUD.APROBADO : ESTADO_SOLICITUD.PENDIENTE,
    ...(autoAprobar ? { fechaAprobacionCredito: serverTimestamp() } : {}),
    creadoEn: serverTimestamp(),
  })

  cronograma.forEach((cuota) => {
    const cuotaRef = doc(collection(prestamoRef, 'cuotas'))
    // comisionistaId se guarda en cada cuota para que la Security Rule
    // pueda validarlo con request.resource.data.comisionistaId sin tener
    // que hacer get() al documento padre. Esto es necesario porque en un
    // batch todas las escrituras ocurren al mismo tiempo: cuando Firestore
    // evalúa la regla de la cuota, el documento padre del préstamo todavía
    // no existe en la base de datos, así que un get() al padre devolvería
    // null y bloquearía la escritura aunque todo sea correcto.
    batch.set(cuotaRef, {
      ...cuota,
      comisionistaId,
      clienteId,
      prestamoId: prestamoRef.id,
    })
  })

  await batch.commit()
  // No revertir un préstamo ya creado si la asignación temporalmente falla.
  if(autoAprobar)try{await numeracionPrestamos('asignar',{prestamoId:prestamoRef.id})}catch(e){console.warn('Numeración pendiente:',e.message)}

  // Aviso push al Maestro: solo tiene sentido si de verdad queda una
  // solicitud pendiente de su aprobacion (si el propio Maestro se
  // autoaprobo, notificarse a si mismo no aporta nada). Fire-and-forget
  // — un push que falla no debe tumbar la creacion del prestamo, que ya
  // se confirmo arriba.
  if (!autoAprobar) {
    try {
      const clienteSnap = await getDoc(doc(db, 'clientes', clienteId))
      const nombreCliente = clienteSnap.exists() ? clienteSnap.data().nombre : 'un cliente'
      await notificarMaestro({
        title: '📋 Nueva solicitud de prestamo',
        body: `${nombreCliente} — S/ ${montoPrestado}`,
        url: '/',
      })
    } catch (err) {
      console.error('[crearPrestamoConCronograma] No se pudo notificar al Maestro:', err)
    }
  }

  return prestamoRef.id
}

/**
 * Reemplaza las condiciones y el cronograma de un préstamo YA EXISTENTE.
 * Solo se usa para editar una solicitud mientras sigue "pendiente" (ver
 * RegistroPrestamo.jsx, modo edicion) — en ese estado ninguna cuota
 * pudo haberse cobrado todavia (creditoAprobado() lo bloquea en las
 * Security Rules), asi que borrar y regenerar todas las cuotas es
 * seguro y no pierde ningun pago real.
 *
 * @param {string} prestamoId
 * @param {object} params  mismos campos que crearPrestamoConCronograma,
 *                 sin los campos de renovacion (un prestamo editado no
 *                 cambia de comisionista/cliente ni su origen).
 */
export async function actualizarPrestamoConCronograma(prestamoId, params) {
  const {
    clienteId,
    comisionistaId,
    montoPrestado,
    tasaInteres,
    tipoCuota,
    numeroCuotas,
    fechaInicio,
    fechaEspecifica,
    sinSeguro,
  } = params

  const montos = calcularMontos(montoPrestado, tasaInteres, sinSeguro)
  const cronograma = generarCronograma({
    montoTotalAPagar: montos.montoTotalAPagar,
    montoSeguro: montos.montoSeguro,
    tipoCuota,
    numeroCuotas,
    fechaInicio,
    fechaEspecifica,
  })

  const prestamoRef = doc(db, 'prestamos', prestamoId)
  const cuotasRef = collection(prestamoRef, 'cuotas')
  // La Security Rule de "list" para el comisionista depende de
  // resource.data.comisionistaId - sin un where() que lo iguale, Firestore
  // rechaza la consulta entera de entrada (no puede verificar que TODOS
  // los resultados cumplirian la regla sin este filtro explicito), aunque
  // el comisionista sea realmente el dueño de todas esas cuotas.
  const cuotasExistentes = await getDocs(query(cuotasRef, where('comisionistaId', '==', comisionistaId)))

  const batch = writeBatch(db)

  batch.update(prestamoRef, {
    tasaInteres,
    tipoCuota,
    fechaInicio,
    ...montos,
    totalCuotas: cronograma.length,
  })

  cuotasExistentes.docs.forEach((d) => batch.delete(d.ref))

  cronograma.forEach((cuota) => {
    const cuotaRef = doc(cuotasRef)
    batch.set(cuotaRef, {
      ...cuota,
      comisionistaId,
      clienteId,
      prestamoId,
    })
  })

  await batch.commit()
}

export async function obtenerPrestamo(prestamoId) {
  const snap = await getDoc(doc(db, 'prestamos', prestamoId))
  return snap.exists() ? { id: snap.id, ...snap.data() } : null
}

/**
 * Marca un préstamo como renovado y lo enlaza con el préstamo nuevo
 * que lo reemplaza (para trazabilidad y para que
 * debeOfrecerRenovacion() no lo vuelva a ofrecer).
 */
export async function marcarPrestamoRenovado(prestamoOrigenId, prestamoNuevoId) {
  await updateDoc(doc(db, 'prestamos', prestamoOrigenId), {
    renovado: true,
    renovadoEn: serverTimestamp(),
    prestamoRenovacionId: prestamoNuevoId,
  })
}

export async function listarPrestamosPorComisionista(comisionistaId) {
  const q = query(collection(db, 'prestamos'), where('comisionistaId', '==', comisionistaId))
  const snap = await getDocs(q)
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

export async function listarPrestamosPorCliente(clienteId) {
  const q = query(collection(db, 'prestamos'), where('clienteId', '==', clienteId))
  const snap = await getDocs(q)
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

/**
 * Cuenta cuantos prestamos de un cliente YA ganaron comision (ya se
 * pagaron por completo) - se usa para saber en que escalon de la regla
 * de comision por cliente cae el prestamo que se esta por completar
 * ahora mismo (ver calcularComisionComisionista en comisionService.js).
 * Sumarle 1 da el numero de ESTE prestamo para ese cliente.
 */
export async function contarPrestamosCompletadosDeCliente(clienteId) {
  const prestamos = await listarPrestamosPorCliente(clienteId)
  return prestamos.filter((p) => p.comisionGanada > 0 || (Number(p.totalCuotas)>0 && Number(p.cuotasPagadas||0)>=Number(p.totalCuotas) && !p.renovado && p.estadoSolicitud!=='pendiente' && p.estadoSolicitud!=='rechazado')).length
}

/**
 * Lista TODOS los préstamos del sistema (uso exclusivo del Maestro:
 * Tab "Reportes y Caja" y Tab "Solicitudes de Crédito"). La regla de
 * seguridad de /prestamos ya autoriza esto vía esMaestro().
 */
export async function listarTodosLosPrestamos() {
  const snap = await getDocs(collection(db, 'prestamos'))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

/**
 * Marca la comision (5% al comisionista) de un grupo de prestamos ya
 * completados como pagada — asi el Tab "Reportes y Caja" > Comision
 * puede dejar de mostrarla como pendiente. Se usa cuando el Maestro le
 * deposita/entrega el corte a un comisionista.
 */
export async function marcarComisionesComoPagadas(prestamoIds, datos) {
  const uid=auth.currentUser?.uid
  const ids=[...new Set(prestamoIds)]
  if(!uid||!ids.length||ids.length>200||!datos||!['Efectivo','Yape','Plin','Transferencia'].includes(datos.metodo)||!/^\d{4}-\d{2}-\d{2}$/.test(datos.fecha))throw Error('Datos de liquidación inválidos')
  if(datos.metodo!=='Efectivo'&&!datos.operacion?.trim())throw Error('Falta número de operación')
  const liquidacionId=crypto.randomUUID()
  return runTransaction(db,async tx=>{
    const perfil=await tx.get(doc(db,'usuarios',uid))
    if(perfil.data()?.role!=='master')throw Error('Sin permiso')
    const snaps=await Promise.all(ids.map(id=>tx.get(doc(db,'prestamos',id))))
    const propietario=snaps[0].data()?.comisionistaId
    if(!propietario||propietario===uid)throw Error('Cartera no elegible')
    const asesor=await tx.get(doc(db,'usuarios',propietario))
    if(asesor.data()?.role!=='collector')throw Error('Comisionista no identificado')
    for(const s of snaps){const p=s.data();if(!p||p.comisionistaId!==propietario||p.comisionPagada||!(Number(p.comisionGanada)>0)||p.estadoSolicitud==='pendiente'||p.estadoSolicitud==='rechazado')throw Error('Comisión ya pagada o no elegible')}
    const total=Math.round(snaps.reduce((n,s)=>n+Number(s.data().comisionGanada),0)*100)/100
    if(Math.abs(total-datos.total)>0.005)throw Error('El importe cambió')
    for(const s of snaps)tx.update(s.ref,{comisionPagada:true,comisionPagadaEn:serverTimestamp(),liquidacionComision:{id:liquidacionId,metodo:datos.metodo,fecha:datos.fecha,operacion:datos.operacion||'',nota:datos.nota||'',registradoPor:uid,total}})
    return liquidacionId
  })
}

/** Revierte marcarComisionesComoPagadas, por si el Maestro se equivoco. */
export async function deshacerPagoComision(prestamoIds) {
  const batch = writeBatch(db)
  prestamoIds.forEach((id) => {
    batch.update(doc(db, 'prestamos', id), {
      comisionPagada: false,
      comisionPagadaEn: null,
      liquidacionComision: null,
    })
  })
  await batch.commit()
}
