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
    const aprobado=p=>p.estadoSolicitud==null||p.estadoSolicitud==='aprobado'
    const valido=n=>Number.isSafeInteger(n)&&n>0
    const tiempo=v=>v?.toMillis?.()??(Number.isFinite(Date.parse(v))?Date.parse(v):0)
    if(accion==='asignar'){
      if(typeof prestamoId!=='string'||!prestamoId||prestamoId.includes('/'))return res.status(400).json({error:'Préstamo inválido'})
      const ref=db.doc('prestamos/'+prestamoId)
      const result=await db.runTransaction(async tx=>{
        const p=await tx.get(ref)
        if(!p.exists)return {error:'Préstamo no disponible',status:404}
        const dato=p.data(),clienteId=dato.clienteId
        if(typeof clienteId!=='string'||!clienteId||clienteId.includes('/'))return {error:'Cliente inválido',status:400}
        const cliente=await tx.get(db.doc('clientes/'+clienteId))
        if(!cliente.exists||(perfil.role!=='master'&&(cliente.data().comisionistaId!==uid||dato.comisionistaId!==uid)))return {error:'Acceso no autorizado',status:403}
        if(!aprobado(dato))return {numero:null}
        const contadorCliente=db.doc('contadoresCliente/'+clienteId)
        const [contadorSnap,lista]=await Promise.all([tx.get(contadorCliente),tx.get(db.collection('prestamos').where('clienteId','==',clienteId))])
        const historico=lista.docs.filter(d=>aprobado(d.data()))
        const existentes=historico.filter(d=>valido(d.data().numeroCliente))
        const nums=existentes.map(d=>d.data().numeroCliente)
        if(new Set(nums).size!==nums.length)return {error:'Numeración individual duplicada; requiere revisión',status:409}
        let ultimo=Math.max(contadorSnap.data()?.ultimo||0,...nums,0)
        const pendientes=historico.filter(d=>!valido(d.data().numeroCliente)).sort((a,b)=>{
          const fecha=d=>tiempo(d.data().fechaAprobacionCredito)||tiempo(d.data().creadoEn)||tiempo(d.data().fechaInicio)
          return fecha(a)-fecha(b)||a.id.localeCompare(b.id)
        })
        let numero=valido(dato.numeroCliente)?dato.numeroCliente:null
        const asignados={}
        for(const d of pendientes.slice(0,400)){
          ultimo++;tx.update(d.ref,{numeroCliente:ultimo});asignados[d.id]=ultimo
          if(d.id===prestamoId)numero=ultimo
        }
        if(pendientes.length)tx.set(contadorCliente,{ultimo},{merge:true})
        return {numero,asignados,restantes:Math.max(0,pendientes.length-400)}
      })
      return res.status(result.status||200).json(result)
    }
    return res.status(400).json({error:'Acción inválida'})
  }catch(e){console.error('numeracion-prestamos',e.code||e.name);return res.status(500).json({error:'No se pudo completar la numeración'})}
}
