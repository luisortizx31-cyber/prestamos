import { ESTADO_CUOTA, solicitudEstaAprobada } from '../models/prestamo.js'
import { calcularResumenCuotas } from './historialPagos.js'

// Los cronogramas se verifican completos y desde el servidor. En los
// registros antiguos pagados, la ruta de la subcolección confirma el
// préstamo aun si faltan los campos redundantes de cliente/comisionista.
// No se aplica esta compatibilidad a cuotas que admiten cobros.
export function motivoSaldoNoVerificado(p,datos,hoy,{clienteId,uid,esMaestro}={}){
  if(!p.comisionistaId||p.clienteId!==clienteId||(!esMaestro&&p.comisionistaId!==uid))return 'Cartera o cliente no coincidente'
  if(!datos)return 'Cronograma en espera'
  if(datos.error)return 'No se pudo consultar el cronograma'
  if(datos.fromCache)return 'Datos sin confirmar por el servidor'
  if(!Array.isArray(datos.cuotas)||!Number.isInteger(Number(p.totalCuotas))||Number(p.totalCuotas)<=0)return 'Cantidad de cuotas no registrada'
  if(datos.cuotas.length!==Number(p.totalCuotas))return 'Cronograma incompleto: '+datos.cuotas.length+' de '+p.totalCuotas+' cuotas'
  for(const q of datos.cuotas){
    const historica=esMaestro&&datos.rutaConfirmada&&q.estado===ESTADO_CUOTA.PAGADO
    if((q.clienteId!==clienteId&&!(historica&&q.clienteId==null))||(q.comisionistaId!==p.comisionistaId&&!(historica&&q.comisionistaId==null))||(q.prestamoId!=null&&q.prestamoId!==p.id))return 'Datos de identificación de una cuota no coincidentes'
    if(!Object.values(ESTADO_CUOTA).includes(q.estado))return 'Estado de una cuota no válido'
    if(q.monto==null||q.monto===''||typeof q.monto==='boolean')return 'Importe de una cuota no registrado'
  }
  if(!calcularResumenCuotas(p,datos,hoy))return 'Importe o fecha de una cuota no válido'
  return null
}

export function resumirCobranzaCliente(prestamos,cronogramas,hoy,{prestamosVerificados=true,clienteId,uid,esMaestro}={}){
  const aprobados=prestamos.filter(p=>solicitudEstaAprobada(p)&&!p.renovado)
  let saldo=0,revision=0,vencidas=0,cobrables=0
  const incidencias=[]
  if(!prestamosVerificados)incidencias.push({motivo:'Lista de préstamos sin confirmar por el servidor'})
  for(const p of aprobados){
    const datos=cronogramas[p.id]
    const motivo=motivoSaldoNoVerificado(p,datos,hoy,{clienteId,uid,esMaestro})
    if(motivo){incidencias.push({prestamoId:p.id,numeroCliente:p.numeroCliente,motivo});continue}
    const r=calcularResumenCuotas(p,datos,hoy)
    saldo+=r.saldo;revision+=r.revision;vencidas+=r.nVencidas
    cobrables+=datos.cuotas.filter(q=>q.estado===ESTADO_CUOTA.PENDIENTE&&!q.recalendarizacionPendiente&&Math.round((Number(q.monto)-Number(q.montoPagado||0))*100)>0).length
  }
  saldo=Math.round(saldo*100)/100
  revision=Math.round(revision*100)/100
  const listo=incidencias.length===0
  return {listo,saldo,revision,vencidas,cobrables,incidencias,sinDeuda:listo&&saldo===0&&revision===0}
}
