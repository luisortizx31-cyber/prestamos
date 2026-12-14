import { initializeApp, cert, getApps } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { getMessaging } from 'firebase-admin/messaging'

// Se inicializa una sola vez por instancia de la funcion serverless
// (Vercel reutiliza el proceso entre invocaciones "calientes").
// FIREBASE_SERVICE_ACCOUNT_KEY es el JSON completo de la cuenta de
// servicio (Firebase Console > Configuracion del proyecto > Cuentas de
// servicio > Generar nueva clave privada), pegado como UNA sola linea
// en la variable de entorno de Vercel.
if (!getApps().length) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY)
  initializeApp({ credential: cert(serviceAccount) })
}

/**
 * Envia una notificacion push a todos los dispositivos del Maestro.
 * Requiere un idToken de Firebase Auth valido (de un comisionista o del
 * propio Maestro) para evitar que cualquiera use este endpoint para
 * mandar spam. El cuerpo del push lo arma el llamador (title/body).
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Metodo no permitido.' })
    return
  }

  const { idToken, title, body, url } = req.body || {}
  if (!idToken || !title) {
    res.status(400).json({ error: 'Faltan idToken y/o title.' })
    return
  }

  try {
    const { uid } = await getAuth().verifyIdToken(idToken, true)
    const perfil = (await getFirestore().doc('usuarios/' + uid).get()).data()
    if (!perfil || perfil.activo === false || !['master','collector'].includes(perfil.role)) {
      res.status(403).json({ error: 'Acceso no autorizado.' })
      return
    }
  } catch {
    res.status(401).json({ error: 'idToken invalido o expirado.' })
    return
  }

  const db = getFirestore()
  const snapMaestros = await db.collection('usuarios').where('role', '==', 'master').get()

  const tokens = snapMaestros.docs.flatMap((d) => d.data().fcmTokens || [])
  if (tokens.length === 0) {
    res.status(200).json({ enviados: 0, motivo: 'El Maestro no tiene notificaciones activadas.' })
    return
  }

  // TODO como "data" (nunca "notification"): si el payload trae un campo
  // "notification", Chrome/Android la muestra el solo con su icono
  // generico, SIN pasar por nuestro onBackgroundMessage — eso causaba una
  // segunda notificacion duplicada que ademas no llevaba a ningun lado al
  // tocarla (le faltaba el data.url). Mandando todo como "data", el unico
  // que la muestra es nuestro propio codigo (ver src/sw.js), con icono y
  // url correctos. FCM exige que los valores de "data" sean strings.
  const respuesta = await getMessaging().sendEachForMulticast({
    tokens,
    data: { title, body: body || '', ...(url ? { url } : {}) },
  })

  // Limpieza: si un token quedo invalido (celular desinstalo la app,
  // permiso revocado, etc.), Firebase lo reporta aca — lo sacamos de
  // Firestore para no seguir intentando enviarle en el futuro.
  const tokensInvalidos = respuesta.responses
    .map((r, i) => (!r.success && esTokenInvalido(r.error) ? tokens[i] : null))
    .filter(Boolean)

  if (tokensInvalidos.length > 0) {
    await Promise.all(
      snapMaestros.docs.map((d) => {
        const restantes = (d.data().fcmTokens || []).filter((t) => !tokensInvalidos.includes(t))
        return restantes.length !== (d.data().fcmTokens || []).length
          ? d.ref.update({ fcmTokens: restantes })
          : null
      })
    )
  }

  res.status(200).json({ enviados: respuesta.successCount, fallidos: respuesta.failureCount })
}

function esTokenInvalido(error) {
  return (
    error?.code === 'messaging/registration-token-not-registered' ||
    error?.code === 'messaging/invalid-registration-token'
  )
}
