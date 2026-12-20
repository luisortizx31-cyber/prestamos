import { ESTADO_CUOTA, ESTADO_SOLICITUD, solicitudEstaAprobada } from '../models/prestamo.js'

export function importeRegistrado(valor){
  if(valor===null||valor===undefined||valor===''||typeof valor==='boolean')return null
  const n=Number(valor)
  return Number.isFinite(n)&&n>=0?n:null
}

// Usar la relación entre documentos y los importes guardados cuando se creó
// el nuevo préstamo, no inferir efectivo entregado de su capital.
export function detalleRenovacion(p,prestamos,datos){
  const mismoCliente=q=>!!q&&!!p.clienteId&&q.clienteId===p.clienteId&&q.id!==p.id
  const destino=prestamos.find(q=>mismoCliente(q)&&q.id===p.prestamoRenovacionId&&(!q.prestamoOrigenId||q.prestamoOrigenId===p.id))||null
  const origen=prestamos.find(q=>mismoCliente(q)&&q.id===p.prestamoOrigenId)||null
  const confirmada=!!p.renovado&&!!destino&&solicitudEstaAprobada(destino)
  const estado=p.renovado?(confirmada?'confirmada':destino?.estadoSolicitud===ESTADO_SOLICITUD.PENDIENTE?'pendiente':destino?.estadoSolicitud===ESTADO_SOLICITUD.RECHAZADO?'rechazada':'sin_verificar'):null
  const cuotas=datos?.cuotas
  const completas=!!cuotas&&!datos.error&&!datos.fromCache&&cuotas.length===Number(p.totalCuotas)&&Number(p.totalCuotas)>0
  const pendientes=completas?cuotas.filter(q=>q.estado===ESTADO_CUOTA.PENDIENTE):null
  const saldoTrasladado=importeRegistrado(destino?.saldoConsolidadoAnterior)
  // El registro histórico guarda el saldo consolidado, pero no la cantidad
  // de cuotas. Solo afirmar el número si coincide con el monto registrado.
  const sumaPendientes=pendientes?.reduce((s,q)=>s+(importeRegistrado(q.monto)??NaN),0)
  const numeroTrasladadas=confirmada&&saldoTrasladado!==null&&Number.isFinite(sumaPendientes)&&Math.round(sumaPendientes*100)===Math.round(saldoTrasladado*100)?pendientes.length:null
  return {destino,origen,confirmada,estado,saldoTrasladado,numeroTrasladadas,pagadas:completas?cuotas.filter(q=>q.estado===ESTADO_CUOTA.PAGADO).length:null,pendientesHistoricas:pendientes?.length??null,dineroNuevo:importeRegistrado(p.montoEntregadoNuevo),deudaAnterior:importeRegistrado(p.saldoConsolidadoAnterior)}
}
