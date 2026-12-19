import { ESTADO_CUOTA, solicitudEstaAprobada } from '../models/prestamo.js'

export function diaFinanciero(v){
  if(!v)return null
  if(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v))return v
  const d=v?.toDate?v.toDate():new Date(v)
  return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(d):null
}
export function calcularResumenCuotas(p,datos,hoy){
  if(!datos?.cuotas||datos.error)return null
  const cuotas=datos.cuotas
  if(cuotas.length!==Number(p.totalCuotas))return null
  let pagado=0,saldo=0,revision=0,vencido=0,nVencidas=0,venceHoy=false,atraso=0,pagadas=0
  const futuras=[]
  for(const c of cuotas){
    const monto=Number(c.monto)
    if(!Number.isFinite(monto)||monto<0)return null
    const abonado=c.estado===ESTADO_CUOTA.PAGADO?monto:Number(c.montoPagado||0)
    if(!Number.isFinite(abonado)||abonado<0)return null
    const confirmado=Math.min(monto,abonado)
    const restante=Math.max(0,monto-confirmado)
    const porVerificar=c.estado===ESTADO_CUOTA.POR_VERIFICAR?Math.min(restante,Math.max(0,Number(c.montoAbono??restante))):0
    if(!Number.isFinite(porVerificar))return null
    pagado+=confirmado;revision+=porVerificar;saldo+=restante-porVerificar
    if(c.estado===ESTADO_CUOTA.PAGADO)pagadas++
    const fecha=diaFinanciero(c.fechaVencimiento)
    if(!fecha&&restante-porVerificar>0)return null
    if(restante-porVerificar>0){
      if(fecha<hoy){vencido+=restante-porVerificar;nVencidas++;atraso=Math.max(atraso,Math.round((Date.parse(hoy)-Date.parse(fecha))/86400000))}
      else {futuras.push(fecha);if(fecha===hoy)venceHoy=true}
    }
  }
  return {pagado,saldo,revision,vencido,nVencidas,venceHoy,atraso,pagadas,proxima:futuras.sort()[0]}
}

export function calcularHistorialPagos(prestamos,cronogramas,hoy){
 const aprobados=prestamos.filter(solicitudEstaAprobada)
 const completos=aprobados.every(p=>Array.isArray(cronogramas[p.id]?.cuotas)&&cronogramas[p.id].cuotas.length===Number(p.totalCuotas))
 const error=aprobados.some(p=>cronogramas[p.id]?.error)
 const incompleto=aprobados.every(p=>cronogramas[p.id])&&!completos&&!error
 const dias=(a,b)=>Math.round((Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000)
 const filas=aprobados.flatMap(p=>(cronogramas[p.id]?.cuotas||[]).map(q=>({p,q})))
 const pagadas=filas.filter(({q})=>q.estado===ESTADO_CUOTA.PAGADO)
 const verificadas=pagadas.flatMap(({p,q})=>{
   const pago=diaFinanciero(q.fechaPago)
   // No atribuir puntualidad a cronogramas modificados sin fecha original.
   const base=diaFinanciero(q.fechaVencimientoOriginal)||(!p.vecesRecalendarizado&&!q.recalendarizada&&!p.renovado?diaFinanciero(q.fechaVencimiento):null)
   return pago&&base?[{dias:Math.max(0,dias(pago,base))}]:[]
 })
 const puntuales=verificadas.filter(x=>x.dias===0).length
 const porcentaje=verificadas.length?Math.round(puntuales/verificadas.length*100):null
 const cerrados=aprobados.filter(p=>!p.renovado&&Number(p.totalCuotas)>0&&(cronogramas[p.id]?.cuotas||[]).filter(q=>q.estado===ESTADO_CUOTA.PAGADO).length>=Number(p.totalCuotas))
 const activos=aprobados.filter(p=>!p.renovado&&!cerrados.includes(p))
 const vencidas=filas.filter(({p,q})=>!p.renovado&&q.estado===ESTADO_CUOTA.PENDIENTE&&diaFinanciero(q.fechaVencimiento)&&diaFinanciero(q.fechaVencimiento)<hoy&&Number(q.monto||0)>Number(q.montoPagado||0))
 const inicio=aprobados.map(p=>diaFinanciero(p.fechaInicio)).filter(Boolean).sort()[0]
 const monto=aprobados.reduce((s,p)=>s+Number(p.montoPrestado||0),0)
 const maxAtrasoPagadas=verificadas.length?Math.max(...verificadas.map(x=>x.dias)):null
 const maxAtrasoActual=vencidas.reduce((max,{q})=>Math.max(max,dias(hoy,diaFinanciero(q.fechaVencimiento))),0)
 const saldos=activos.map(p=>calcularResumenCuotas(p,cronogramas[p.id],hoy))
 const saldoVerificado=completos&&saldos.every(Boolean)
 const saldo=saldoVerificado?saldos.reduce((s,r)=>s+r.saldo,0):null
 const revision=saldoVerificado?saldos.reduce((s,r)=>s+r.revision,0):null
 return {aprobados,completos,error,incompleto,filas,pagadas,verificadas,puntuales,porcentaje,cerrados,activos,vencidas,inicio,monto,maxAtrasoPagadas,maxAtrasoActual,saldo,revision,dias}
}
