import { auth } from '../config/firebase'
export async function portalClientes(accion, clienteId) {
  const user=auth.currentUser
  if (!user) throw new Error('Inicia sesión nuevamente.')
  const response=await fetch('/api/portal-clientes',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify({accion,clienteId})})
  const data=await response.json()
  if(!response.ok) throw new Error(data.error || 'No se pudo completar la consulta.')
  return data
}
