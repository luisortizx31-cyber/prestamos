import { initializeApp, cert, getApps } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store')
  if(req.method!=='POST')return res.status(405).json({error:'Método no permitido'})
  try{
    if(!getApps().length)initializeApp({credential:cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY))})
    const db=getFirestore()
    let uid
    try{uid=(await getAuth().verifyIdToken((req.headers.authorization||'').replace(/^Bearer /,''),true)).uid}catch{return res.status(401).json({error:'Sesión no válida'})}
    const perfil=(await db.doc('usuarios/'+uid).get()).data()
    if(!perfil||perfil.activo===false||!['master','collector'].includes(perfil.role))return res.status(403).json({error:'Acceso no autorizado'})
    const {accion,prestamoId,numero}=req.body||{}
    const contador=db.doc('contadores/prestamos')
    if(accion==='buscar'){
      if(!Number.isSafeInteger(numero)||numero<1)return res.status(400).json({error:'Número inválido'})
      let q=db.collection('prestamos').where('numeroPrestamo','==',numero)
      if(perfil.role!=='master')q=q.where('comisionistaId','==',uid)
      const snap=await q.limit(2).get()
      if(snap.size>1)return res.status(409).json({error:'Numeración duplicada; requiere revisión'})
      const p=snap.docs[0]?.data()
      return res.status(200).json({clienteId:p?.clienteId||null})
    }
    if(accion==='migrar'){
      if(perfil.role!=='master')return res.status(403).json({error:'Solo el Maestro puede numerar préstamos antiguos'})
      const snap=await db.collection('prestamos').get()
      const existentes=snap.docs.filter(d=>Number.isSafeInteger(d.data().numeroPrestamo)&&d.data().numeroPrestamo>0)
      const numeros=existentes.map(d=>d.data().numeroPrestamo)
      if(new Set(numeros).size!==numeros.length)return res.status(409).json({error:'Hay números duplicados; no se modificó la numeración'})
      const max=numeros.reduce((a,b)=>Math.max(a,b),0)
      await db.runTransaction(async tx=>{const c=await tx.get(contador);tx.set(contador,{ultimo:Math.max(c.data()?.ultimo||0,max),inicializado:true},{merge:true})})
      const pendientes=snap.docs.filter(d=>!Number.isSafeInteger(d.data().numeroPrestamo)||d.data().numeroPrestamo<1).sort((a,b)=>{
        const tiempo=d=>d.data().creadoEn?.toMillis?.()??d.data().fechaInicio?.toMillis?.()??0
        return tiempo(a)-tiempo(b)||a.id.localeCompare(b.id)
      })
      let asignados=0
      for(const item of pendientes.slice(0,100)){
        const cambiado=await db.runTransaction(async tx=>{
          const [c,p]=await Promise.all([tx.get(contador),tx.get(item.ref)])
          if(!p.exists||(Number.isSafeInteger(p.data().numeroPrestamo)&&p.data().numeroPrestamo>0))return false
          const n=(c.data().ultimo||0)+1
          tx.update(contador,{ultimo:n});tx.update(item.ref,{numeroPrestamo:n});return true
        })
        if(cambiado)asignados++
      }
      return res.status(200).json({asignados,restantes:Math.max(0,pendientes.length-100)})
    }
    if(accion==='asignar'){
      if(typeof prestamoId!=='string'||!prestamoId||prestamoId.includes('/'))return res.status(400).json({error:'Préstamo inválido'})
      const ref=db.doc('prestamos/'+prestamoId)
      const result=await db.runTransaction(async tx=>{
        const [c,p]=await Promise.all([tx.get(contador),tx.get(ref)])
        if(!p.exists||(perfil.role!=='master'&&p.data().comisionistaId!==uid))return {error:'Préstamo no disponible',status:403}
        if(Number.isSafeInteger(p.data().numeroPrestamo)&&p.data().numeroPrestamo>0)return {numero:p.data().numeroPrestamo}
        if(!c.data()?.inicializado)return {error:'El Maestro debe inicializar la numeración en Ajustes',status:409}
        const n=c.data().ultimo+1
        tx.update(contador,{ultimo:n});tx.update(ref,{numeroPrestamo:n})
        return {numero:n}
      })
      return res.status(result.status||200).json(result)
    }
    return res.status(400).json({error:'Acción inválida'})
  }catch(e){console.error('numeracion-prestamos',e.code||e.name);return res.status(500).json({error:'No se pudo completar la numeración'})}
}
