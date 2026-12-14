import { initializeApp, cert, getApps } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { randomInt } from 'node:crypto'

function fecha(v) {
  if (!v) return null
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v
  const d = v.toDate ? v.toDate() : new Date(v)
  return Number.isNaN(d.getTime()) ? null : new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Lima', year:'numeric', month:'2-digit', day:'2-digit'}).format(d)
}
export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store')
  if (req.method !== 'POST') return res.status(405).json({error:'Método no permitido'})
  try {
    if (!getApps().length) initializeApp({credential:cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY))})
    const auth=getAuth(), db=getFirestore()
    let uid
    try { uid=(await auth.verifyIdToken((req.headers.authorization || '').replace(/^Bearer /,''),true)).uid }
    catch { return res.status(401).json({error:'Sesión no válida'}) }
    const perfil=(await db.doc('usuarios/'+uid).get()).data()
    if (!perfil || perfil.activo===false) return res.status(403).json({error:'Acceso no autorizado'})
    const {accion,clienteId}=req.body || {}
    if (accion==='consulta' && perfil.role==='client') {
      const vinculo=(await db.doc('accesos_clientes/'+uid).get()).data()
      if (!vinculo || vinculo.activo!==true) return res.status(403).json({error:'Acceso desactivado'})
      const cliente=(await db.doc('clientes/'+vinculo.clienteId).get()).data()
      if (!cliente) return res.status(404).json({error:'Cliente no disponible'})
      const snap=await db.collection('prestamos').where('clienteId','==',vinculo.clienteId).get()
      const prestamos=await Promise.all(snap.docs.map(async doc=>{
        const p=doc.data()
        const estado=p.estadoSolicitud || 'aprobado'
        const cuotas=estado==='aprobado' ? (await doc.ref.collection('cuotas').get()).docs.map(q=>{
          const c=q.data()
          return {numero:c.numero,monto:c.monto,fecha:fecha(c.fechaVencimiento),estado:c.estado}
        }).sort((a,b)=>a.numero-b.numero) : []
        return {id:doc.id,estado,montoPrestado:p.montoPrestado,fecha:fecha(p.fechaInicio),renovado:!!p.renovado,cuotas}
      }))
      return res.status(200).json({nombre:cliente.nombre,prestamos})
    }
    if (perfil.role!=='master') return res.status(403).json({error:'Solo el Maestro puede administrar accesos'})
    if (accion==='listar') {
      const [clientes,accesos]=await Promise.all([db.collection('clientes').get(),db.collection('accesos_clientes').get()])
      const mapa=new Map(accesos.docs.map(d=>[d.data().clienteId,{uid:d.id,activo:d.data().activo}]))
      return res.status(200).json({clientes:clientes.docs.map(d=>({id:d.id,nombre:d.data().nombre,dni:d.data().dni,acceso:mapa.get(d.id)||null}))})
    }
    if (typeof clienteId!=='string' || !clienteId || clienteId.includes('/')) return res.status(400).json({error:'Cliente inválido'})
    const cliente=(await db.doc('clientes/'+clienteId).get()).data()
    if (!cliente || !/^\d{8}$/.test(cliente.dni || '')) return res.status(400).json({error:'Cliente o DNI inválido'})
    const existentes=await db.collection('accesos_clientes').where('clienteId','==',clienteId).get()
    if (accion==='crear') {
      if (!existentes.empty) return res.status(409).json({error:'Este cliente ya tiene acceso'})
      const pin=String(randomInt(100000,1000000))
      let user
      try { user=await auth.createUser({email:cliente.dni+'@'+(process.env.VITE_AUTH_VIRTUAL_DOMAIN || 'usuarios.app'),password:pin}) }
      catch(e) { if(e.code==='auth/email-already-exists') return res.status(409).json({error:'Este DNI ya tiene una cuenta. No se modificó.'}); throw e }
      try {
        const batch=db.batch()
        batch.create(db.doc('usuarios/'+user.uid),{uid:user.uid,role:'client',nombre:cliente.nombre,dni:cliente.dni,activo:true})
        batch.create(db.doc('accesos_clientes/'+user.uid),{clienteId,activo:true})
        await batch.commit()
      } catch(e) { await auth.deleteUser(user.uid); throw e }
      return res.status(200).json({pin})
    }
    if (existentes.size!==1) return res.status(409).json({error:'No existe un acceso único para este cliente'})
    const acceso=existentes.docs[0], target=acceso.id
    const targetPerfil=(await db.doc('usuarios/'+target).get()).data()
    if(targetPerfil?.role!=='client') return res.status(409).json({error:'Cuenta no válida'})
    if(accion==='activar' || accion==='desactivar'){
      const activo=accion==='activar'
      const batch=db.batch()
      batch.update(acceso.ref,{activo})
      batch.update(db.doc('usuarios/'+target),{activo})
      await batch.commit()
      await auth.updateUser(target,{disabled:!activo})
      if(!activo) await auth.revokeRefreshTokens(target)
      return res.status(200).json({ok:true})
    }
    if(accion==='restablecer'){
      const pin=String(randomInt(100000,1000000))
      await auth.updateUser(target,{password:pin})
      await auth.revokeRefreshTokens(target)
      return res.status(200).json({pin})
    }
    return res.status(400).json({error:'Acción inválida'})
  } catch(e) { console.error('portal-clientes',e.code || e.name); return res.status(500).json({error:'No se pudo completar la operación. Contacta al administrador.'}) }
}
