import { initializeApp, cert, getApps } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'

export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store')
  if(req.method!=='POST')return res.status(405).json({error:'Método no permitido.'})
  try {
    if(!getApps().length)initializeApp({credential:cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY))})
    const db=getFirestore()
    let uid
    try{uid=(await getAuth().verifyIdToken((req.headers.authorization||'').replace(/^Bearer /,''),true)).uid}
    catch{return res.status(401).json({error:'Sesión vencida. Vuelve a ingresar.'})}
    const perfil=(await db.doc('usuarios/'+uid).get()).data()
    if(!perfil||perfil.activo===false||!['master','collector'].includes(perfil.role))return res.status(403).json({error:'No tienes permiso para consultar DNI.'})
    const {dni}=req.body||{}
    if(typeof dni!=='string'||!/^\d{8}$/.test(dni))return res.status(400).json({error:'Ingresa un DNI de 8 dígitos.'})
    const token=process.env.APIPERU_TOKEN
    if(!token)return res.status(503).json({error:'Falta configurar el token de APIPeru en el servidor.'})
    // Límite por usuario autenticado, sin almacenar el DNI ni los datos devueltos.
    const ahora=Date.now(),minuto=Math.floor(ahora/60000),dia=Math.floor(ahora/86400000)
    const ref=db.doc('limitesConsultaDni/'+uid)
    const permitido=await db.runTransaction(async tx=>{
      const dato=(await tx.get(ref)).data()||{}
      const porMinuto=dato.minuto===minuto?Number(dato.porMinuto||0):0
      const porDia=dato.dia===dia?Number(dato.porDia||0):0
      if(porMinuto>=15||porDia>=100)return false
      tx.set(ref,{minuto,dia,porMinuto:porMinuto+1,porDia:porDia+1})
      return true
    })
    if(!permitido)return res.status(429).json({error:'Límite de consultas alcanzado. Intenta más tarde.'})
    // Ruta documentada actualmente por el proveedor. La clave nunca se envía al navegador.
    const respuesta=await fetch('https://api.apiperu.dev/dni',{
      method:'POST',headers:{Authorization:'Bearer '+token,Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({dni}),signal:AbortSignal.timeout(12000)
    })
    if(respuesta.status===401||respuesta.status===403)return res.status(503).json({error:'APIPeru rechazó la credencial. Solicita al administrador que revise la clave.'})
    if(respuesta.status===402)return res.status(503).json({error:'APIPeru indica que faltan créditos o un plan activo.'})
    if(respuesta.status===429)return res.status(429).json({error:'APIPeru alcanzó un límite de consultas. Intenta más tarde.'})
    if(respuesta.status===404)return res.status(404).json({error:'El servicio no devolvió datos para este DNI.'})
    if(!respuesta.ok)return res.status(502).json({error:'APIPeru no está disponible. Intenta más tarde.'})
    const json=await respuesta.json()
    const data=json?.data
    if(json?.success!==true||!data)return res.status(502).json({error:'APIPeru no pudo completar la consulta. Revisa el servicio o intenta más tarde.'})
    if((data.numero??data.dni)!=null&&String(data.numero??data.dni)!==dni)return res.status(502).json({error:'La respuesta del proveedor no coincide con el DNI consultado.'})
    const partes=[data.names||data.nombres,data.paternalSurname||data.apellido_paterno,data.maternalSurname||data.apellido_materno].filter(v=>typeof v==='string'&&v.trim())
    const nombre=(partes.length===3?partes.join(' '):typeof data.nombre_completo==='string'?data.nombre_completo:typeof data.fullName==='string'?data.fullName:partes.join(' ')).trim()
    if(!nombre||/[＊*•]/.test(nombre))return res.status(404).json({error:'El proveedor no devolvió un nombre completo utilizable.'})
    return res.status(200).json({data:{fullName:nombre}})
  }catch(e){
    console.error('consulta-dni',e?.code||e?.name||'error')
    return res.status(503).json({error:'No se pudo conectar al servicio de DNI. Puedes introducir el nombre manualmente.'})
  }
}
