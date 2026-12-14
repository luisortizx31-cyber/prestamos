import { auth } from '../config/firebase'
export async function numeracionPrestamos(accion,datos={}){
  const token=await auth.currentUser?.getIdToken()
  if(!token)throw new Error('Inicia sesión nuevamente')
  const res=await fetch('/api/numeracion-prestamos',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({accion,...datos})})
  const data=await res.json()
  if(!res.ok)throw new Error(data.error||'No se pudo completar la numeración')
  return data
}
export function numeroVisible(p){return Number.isSafeInteger(p?.numeroPrestamo)&&p.numeroPrestamo>0?'N.º '+String(p.numeroPrestamo).padStart(4,'0'):'Sin número asignado'}
