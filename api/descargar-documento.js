import { initializeApp, cert, getApps } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'

const limite=3*1024*1024
// Solo resolver referencias del bucket propio. Nunca descargar URLs
// arbitrarias proporcionadas por el navegador.
function rutaGuardada(url,bucket){
  if(typeof url!=='string')return null
  try{
    const u=new URL(url)
    if(u.protocol==='gs:'&&u.hostname===bucket)return decodeURIComponent(u.pathname.slice(1))
    if(u.protocol!=='https:'||u.port||u.username||u.password)return null
    if(u.hostname==='firebasestorage.googleapis.com'){
      const m=u.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/)
      return m&&decodeURIComponent(m[1])===bucket?decodeURIComponent(m[2]):null
    }
    if(u.hostname==='storage.googleapis.com'){
      const pref='/'+bucket+'/'
      return u.pathname.startsWith(pref)?decodeURIComponent(u.pathname.slice(pref.length)):null
    }
    return null
  }catch{return null}
}
function rutaDelCliente(ruta,clienteId){
  const pref='clientes/'+clienteId+'/'
  if(typeof ruta!=='string'||!ruta.startsWith(pref))return false
  const archivo=ruta.slice(pref.length)
  return !!archivo&&archivo!=='.'&&archivo!=='..'&&!/[\/\\\x00-\x1f\x7f]/.test(archivo)
}
function tipoImagen(bytes){
  const at=(start,s)=>Array.from(s).every((c,i)=>bytes[start+i]===c.charCodeAt(0))
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return ['image/jpeg','jpg']
  if(bytes[0]===137&&at(1,'PNG')&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10)return ['image/png','png']
  if(at(0,'RIFF')&&at(8,'WEBP'))return ['image/webp','webp']
  if(at(0,'GIF87a')||at(0,'GIF89a'))return ['image/gif','gif']
  if(at(4,'ftyp')&&(at(8,'avif')||at(8,'avis')))return ['image/avif','avif']
  return null
}
export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store, max-age=0')
  res.setHeader('X-Content-Type-Options','nosniff')
  if(req.method!=='POST')return res.status(405).json({error:'Método no permitido'})
  try{
    const bucket=process.env.VITE_FIREBASE_STORAGE_BUCKET
    if(!bucket)return res.status(503).json({error:'Almacenamiento no configurado'})
    if(!getApps().length)initializeApp({credential:cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY))})
    let uid
    try{uid=(await getAuth().verifyIdToken((req.headers.authorization||'').replace(/^Bearer /,''),true)).uid}
    catch{return res.status(401).json({error:'Inicia sesión nuevamente'})}
    const db=getFirestore()
    const perfil=(await db.doc('usuarios/'+uid).get()).data()
    if(!perfil||perfil.activo===false||!['master','collector'].includes(perfil.role))return res.status(403).json({error:'Acceso no autorizado'})
    const {clienteId,lado,ruta}=req.body||{}
    if(typeof clienteId!=='string'||!clienteId||clienteId.length>150||/[\/\\\x00-\x1f\x7f]/.test(clienteId)||clienteId==='.'||clienteId==='..')return res.status(400).json({error:'Cliente inválido'})
    const cliente=(await db.doc('clientes/'+clienteId).get()).data()
    if(!cliente||(perfil.role!=='master'&&cliente.comisionistaId!==uid))return res.status(403).json({error:'Documento no autorizado'})
    let objeto,nombre
    if(lado==='frente'||lado==='reverso'){
      objeto=rutaGuardada(cliente[lado==='frente'?'dniFrenteUrl':'dniReversoUrl'],bucket)
      nombre='DNI_'+lado
    }else if(lado==null&&typeof ruta==='string'){
      objeto=ruta
      nombre='Documento_cliente'
    }else{return res.status(400).json({error:'Documento inválido'})}
    if(!rutaDelCliente(objeto,clienteId))return res.status(404).json({error:'Documento no disponible en la carpeta del cliente'})
    const almacen=getStorage().bucket(bucket)
    const archivo=almacen.file(objeto)
    const [metadata]=await archivo.getMetadata()
    const size=Number(metadata.size)
    if(!Number.isFinite(size)||size<1||size>limite||!metadata.generation)return res.status(413).json({error:'El documento supera el límite de descarga'})
    // Fijar generación para no leer un archivo reemplazado entre consultas.
    const [bytes]=await almacen.file(objeto,{generation:metadata.generation}).download()
    if(bytes.length!==size||bytes.length>limite)return res.status(409).json({error:'El documento cambió; inténtalo nuevamente'})
    const tipo=tipoImagen(bytes)
    if(!tipo)return res.status(415).json({error:'El archivo no es una imagen compatible'})
    res.setHeader('Content-Type',tipo[0])
    res.setHeader('Content-Disposition','attachment; filename="'+nombre+'.'+tipo[1]+'"')
    return res.status(200).send(bytes)
  }catch(err){
    // No registrar URLs, tokens, imágenes ni datos de identidad.
    if(err?.code===404)return res.status(404).json({error:'Documento no encontrado'})
    return res.status(500).json({error:'No fue posible descargar el documento'})
  }
}
