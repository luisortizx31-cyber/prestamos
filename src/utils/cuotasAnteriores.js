import { ESTADO_CUOTA } from '../models/prestamo.js'

// Solo cuotas del mismo préstamo. Un abono confirmado no cancela el saldo restante;
// un cobro por verificar se distingue de una deuda todavía sin cobrar.
export function resumirCuotasAnteriores(cuotas,numero){
  const objetivo=Number(numero)
  if(!Number.isInteger(objetivo)||objetivo<1)return null
  if(objetivo===1)return {pendientes:[],porVerificar:[],saldo:0,incompleto:false}
  if(!Array.isArray(cuotas))return null
  const pendientes=[],porVerificar=[],vistos=new Set()
  let centimos=0,incompleto=false
  for(const c of cuotas){
    const n=Number(c.numero)
    if(!Number.isInteger(n)||n<1){incompleto=true;continue}
    if(n>=objetivo)continue
    if(vistos.has(n)){incompleto=true;continue}
    vistos.add(n)
    if(c.estado===ESTADO_CUOTA.PAGADO)continue
    if(![ESTADO_CUOTA.PENDIENTE,ESTADO_CUOTA.POR_VERIFICAR].includes(c.estado)){incompleto=true;continue}
    const monto=Number(c.monto),pagado=Number(c.montoPagado||0)
    if(!Number.isFinite(monto)||!Number.isFinite(pagado)||monto<0||pagado<0){incompleto=true;continue}
    const saldo=Math.max(0,Math.round((monto-pagado)*100))
    if(!saldo)continue
    if(c.estado===ESTADO_CUOTA.POR_VERIFICAR)porVerificar.push(n)
    else{pendientes.push(n);centimos+=saldo}
  }
  return {pendientes:pendientes.sort((a,b)=>a-b),porVerificar:porVerificar.sort((a,b)=>a-b),saldo:centimos/100,incompleto:incompleto||vistos.size!==objetivo-1}
}
export function textoCuotas(numeros){
  return numeros.join(', ')
}
