import { auth } from '../config/firebase'

// Solo la sesión autenticada solicita la consulta; la clave del proveedor queda en el servidor.
export async function consultarDni(dni) {
  if(!/^\d{8}$/.test(dni))throw new Error('Ingresa un DNI de 8 dígitos.')
  const usuario=auth.currentUser
  if(!usuario)throw new Error('Sesión vencida. Vuelve a ingresar.')
  const token=await usuario.getIdToken()
  let response
  try{response=await fetch('/api/consulta-dni',{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify({dni})
  })}catch{throw new Error('No hay conexión con el servicio de DNI. Intenta nuevamente.')}
  let json
  try{json=await response.json()}catch{throw new Error('El servicio de DNI no respondió correctamente.')}
  if(!response.ok||!json?.data?.fullName)throw new Error(json?.error||'No se pudo completar la consulta de DNI.')
  return json.data
}
