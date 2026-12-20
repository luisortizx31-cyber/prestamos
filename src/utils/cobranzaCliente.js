import { ESTADO_CUOTA, solicitudEstaAprobada } from '../models/prestamo.js'
import { calcularResumenCuotas } from './historialPagos.js'

// Nunca inferir deuda cero a partir del filtro de cobranza ni del contador
// de cuotas pagadas del préstamo: comprobar sus cronogramas completos.
export function resumirCobranzaCliente(prestamos,cronogramas,hoy,{prestamosVerificados=true,clienteId,uid,esMaestro}={}){
  const aprobados=prestamos.filter(p=>solicitudEstaAprobada(p)&&!p.renovado)
  let listo=prestamosVerificados,saldo=0,revision=0,vencidas=0,cobrables=0
  for(const p of aprobados){
    const datos=cronogramas[p.id]
    const r=calcularResumenCuotas(p,datos,hoy)
    if(!r||datos?.fromCache||!(Number(p.totalCuotas)>0)){listo=false;continue}
    if(!p.comisionistaId||p.clienteId!==clienteId||(!esMaestro&&p.comisionistaId!==uid)||datos.cuotas.some(q=>q.clienteId!==clienteId||q.comisionistaId!==p.comisionistaId||!Object.values(ESTADO_CUOTA).includes(q.estado))){listo=false;continue}
    saldo+=r.saldo;revision+=r.revision;vencidas+=r.nVencidas
    cobrables+=datos.cuotas.filter(q=>q.estado===ESTADO_CUOTA.PENDIENTE&&!q.recalendarizacionPendiente&&Math.round((Number(q.monto)-Number(q.montoPagado||0))*100)>0).length
  }
  saldo=Math.round(saldo*100)/100
  revision=Math.round(revision*100)/100
  return {listo,saldo,revision,vencidas,cobrables,sinDeuda:listo&&saldo===0&&revision===0}
}
