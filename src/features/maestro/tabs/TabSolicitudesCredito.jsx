import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { collection, doc, getDoc, onSnapshot } from 'firebase/firestore'
import { db } from '../../../config/firebase'
import {
  aprobarSolicitudCredito,
  rechazarSolicitudCredito,
} from '../../../services/solicitudesCreditoService'
import { ESTADO_SOLICITUD, TIPO_CUOTA_LABELS, solicitudEstaAprobada } from '../../../models/prestamo'
import { calcularHistorialPagos, diaFinanciero } from '../../../utils/historialPagos'
import { BotonExportarExcel } from '../../shared/BotonExportarExcel'

export default function TabSolicitudesCredito() {
  const [solicitudes, setSolicitudes] = useState([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState(null)
  const [procesando, setProcesando] = useState(false)
  const [rechazando, setRechazando] = useState(null)
  const [motivo, setMotivo] = useState('')
  const [params] = useSearchParams()
  const solicitudRegreso = params.get('solicitud')
  const regresoAtendido = useRef(null)
  useEffect(()=>{
    if(!solicitudRegreso){regresoAtendido.current=null;return}
    if(cargando||regresoAtendido.current===solicitudRegreso)return
    const tarjeta=document.getElementById('solicitud-'+solicitudRegreso)
    if(tarjeta){regresoAtendido.current=solicitudRegreso;tarjeta.scrollIntoView({block:'center'});tarjeta.focus({preventScroll:true})}
  },[cargando,solicitudes,solicitudRegreso])

  async function cargarNombres(coleccion, ids) {
    const mapa = {}
    await Promise.all(
      ids.map(async (id) => {
        const snap = await getDoc(doc(db, coleccion, id))
        if (snap.exists()) mapa[id] = snap.data().nombre
      })
    )
    return mapa
  }

  // En tiempo real (onSnapshot, no una carga unica): una solicitud
  // nueva aparece sola, y una que el Maestro acaba de aprobar/rechazar
  // desaparece sola de la lista, sin tener que recargar la pantalla.
  useEffect(() => {
    setCargando(true)
    setErrorCarga(null)
    let activo=true, version=0
    const unsub = onSnapshot(
      collection(db, 'prestamos'),
      {includeMetadataChanges:true},
      async (snap) => {
        const actual=++version
        try {
          const todos = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          const pendientes = todos.filter((p) => p.estadoSolicitud === ESTADO_SOLICITUD.PENDIENTE)

          const clienteIds = [...new Set(pendientes.map((p) => p.clienteId).filter(Boolean))]
          const comisionistaIds = [...new Set(pendientes.map((p) => p.comisionistaId).filter(Boolean))]

          const [nombresCliente, nombresComisionista] = await Promise.all([
            cargarNombres('clientes', clienteIds),
            cargarNombres('usuarios', comisionistaIds),
          ])

          const historialPorCliente=new Map(clienteIds.map(id=>[id,[]]))
          for(const p of todos)if(solicitudEstaAprobada(p)&&historialPorCliente.has(p.clienteId))historialPorCliente.get(p.clienteId).push(p)
          const conNombres = pendientes
            .map((p) => ({
              ...p,
              historialVerificado:!snap.metadata.fromCache,
              historial:historialPorCliente.get(p.clienteId)||[],
              clienteNombre: nombresCliente[p.clienteId] || 'Cliente',
              comisionistaNombre: nombresComisionista[p.comisionistaId] || 'Comisionista',
            }))
            .sort((a, b) => {
              const fa = a.creadoEn?.toDate ? a.creadoEn.toDate() : new Date(a.creadoEn || 0)
              const fb = b.creadoEn?.toDate ? b.creadoEn.toDate() : new Date(b.creadoEn || 0)
              return fa - fb
            })

          if(activo&&version===actual){setSolicitudes(conNombres);setErrorCarga(null)}
        } catch (err) {
          console.error('[TabSolicitudesCredito]', err)
          if(activo&&version===actual)setErrorCarga('Ocurrio un error al cargar las solicitudes.')
        } finally {
          if(activo&&version===actual)setCargando(false)
        }
      },
      (err) => {
        console.error('[TabSolicitudesCredito]', err)
        setErrorCarga(
          err.code === 'permission-denied'
            ? 'No tienes permiso para ver las solicitudes.'
            : 'Ocurrio un error al cargar las solicitudes.'
        )
        setCargando(false)
      }
    )
    return () => {activo=false;unsub()}
  }, [])

  async function handleAprobar(solicitud) {
    setProcesando(true)
    try {
      await aprobarSolicitudCredito(solicitud.id)
    } catch (err) {
      console.error('[TabSolicitudesCredito] aprobar', err)
    } finally {
      setProcesando(false)
    }
  }

  async function confirmarRechazo(solicitud) {
    setProcesando(true)
    try {
      await rechazarSolicitudCredito(solicitud.id, motivo.trim())
      setRechazando(null)
      setMotivo('')
    } catch (err) {
      console.error('[TabSolicitudesCredito] rechazar', err)
    } finally {
      setProcesando(false)
    }
  }

  if (cargando) {
    return <p className="text-center text-ink-soft py-10">Cargando...</p>
  }

  if (errorCarga) {
    return (
      <div className="rounded-2xl border border-danger/30 bg-danger-soft p-5 text-center">
        <p className="text-danger font-medium">{errorCarga}</p>
      </div>
    )
  }

  if (solicitudes.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line p-8 text-center">
        <p className="text-2xl mb-2">📭</p>
        <p className="text-ink font-medium">No hay solicitudes de credito pendientes</p>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between rounded-2xl bg-gold p-4 text-white">
        <div>
          <p className="text-xs uppercase tracking-wide text-white/70">Por aprobar</p>
          <p className="text-2xl font-bold">
            {solicitudes.length} solicitud{solicitudes.length !== 1 ? 'es' : ''}
          </p>
        </div>
        <span className="text-3xl">📝</span>
      </div>

      <div className="flex justify-end mb-3">
        <BotonExportarExcel
          nombreArchivo="solicitudes_credito_pendientes"
          nombreHoja="Solicitudes"
          label="Excel"
          columnas={[
            { header: 'Cliente', key: 'clienteNombre', width: 25 },
            { header: 'Comisionista', key: 'comisionistaNombre', width: 25 },
            { header: 'Monto (S/)', key: 'montoPrestado', width: 14 },
            { header: 'Interes %', key: 'tasaInteres', width: 12 },
            { header: 'Tipo de cuota', key: 'tipoCuotaTexto', width: 16 },
            { header: 'Cuotas', key: 'totalCuotas', width: 10 },
          ]}
          filas={solicitudes.map((s) => ({
            ...s,
            tipoCuotaTexto: TIPO_CUOTA_LABELS[s.tipoCuota] || s.tipoCuota,
          }))}
        />
      </div>
      <ul className="space-y-3">
      {solicitudes.map((s) => (
        <li key={s.id} id={'solicitud-'+s.id} tabIndex={-1} className="rounded-2xl border border-gold/50 bg-surface p-4 shadow-sm focus-visible:outline focus-visible:outline-brand">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="min-w-0 flex-1">
              <p className="font-bold text-ink break-words">
                {s.clienteNombre}
              </p>
              <p className="text-xs text-ink-soft">
                Comisionista: {s.comisionistaNombre}
              </p>
            </div>
            <p className="money shrink-0 whitespace-nowrap text-lg font-extrabold text-gold">
              S/ {(s.montoPrestado || 0).toFixed(2)}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs text-ink-soft mb-3">
            <p>Interes: {s.tasaInteres}%</p>
            <p>Seguro: S/ {(s.montoSeguro || 0).toFixed(2)}</p>
            <p>{TIPO_CUOTA_LABELS[s.tipoCuota]}</p>
            <p>{s.totalCuotas} cuota{s.totalCuotas !== 1 ? 's' : ''}</p>
          </div>

          {s.clienteId&&<>
            {s.historialVerificado?<ResumenSolicitud prestamos={s.historial}/>:<p className="mb-3 rounded-xl bg-paper p-3 text-xs text-ink-soft">Historial pendiente de verificar con el servidor.</p>}
            <Link to={'/clientes/'+encodeURIComponent(s.clienteId)+'?'+new URLSearchParams({seccion:'historial-pagos',solicitud:s.id})} onClick={()=>window.scrollTo(0,0)} className="mb-3 flex items-center justify-center gap-2 rounded-xl bg-brand p-3 text-sm font-bold text-white"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-5 w-5"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 16v-4m4 4V8m4 8v-6" strokeLinecap="round"/></svg>Evaluar cliente <span aria-hidden="true">›</span></Link>
          </>}
          {rechazando === s.id ? (
            <div className="space-y-2">
              <input
                type="text"
                autoFocus
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Motivo del rechazo (opcional)"
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus-visible:border-brand"
              />
              <div className="flex gap-2">
                <button
                  onClick={() => { setRechazando(null); setMotivo('') }}
                  className="flex-1 rounded-lg border border-line bg-surface py-2 text-sm text-ink-soft"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => confirmarRechazo(s)}
                  disabled={procesando}
                  className="flex-1 rounded-lg bg-danger py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  Confirmar rechazo
                </button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <button
                onClick={() => setRechazando(s.id)}
                disabled={procesando}
                className="flex-1 rounded-lg border border-danger/30 bg-surface py-2 text-sm font-medium text-danger disabled:opacity-50"
              >
                Rechazar
              </button>
              <button
                onClick={() => handleAprobar(s)}
                disabled={procesando}
                className="flex-1 rounded-lg bg-success py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                Aprobar
              </button>
              <Link
                to={`/prestamos/${s.id}/cuotas`}
                className="flex items-center justify-center rounded-lg border border-line bg-surface px-3 text-sm text-ink-soft"
              >
                Ver cuotas
              </Link>
            </div>
          )}
        </li>
      ))}
      </ul>
    </div>
  )
}

function ResumenSolicitud({prestamos}){
  const [cronogramas,setCronogramas]=useState({})
  const [hoy,setHoy]=useState(()=>diaFinanciero(new Date()))
  const ids=prestamos.map(p=>p.id).sort().join(',')
  useEffect(()=>{
    const timer=setInterval(()=>setHoy(diaFinanciero(new Date())),60000)
    return ()=>clearInterval(timer)
  },[])
  useEffect(()=>{
    setCronogramas({})
    if(!ids)return
    let activo=true
    const cancelar=ids.split(',').map(id=>onSnapshot(collection(db,'prestamos',id,'cuotas'),{includeMetadataChanges:true},snap=>{
      if(activo&&!snap.metadata.fromCache)setCronogramas(prev=>({...prev,[id]:{cuotas:snap.docs.map(d=>d.data())}}))
    },()=>{if(activo)setCronogramas(prev=>({...prev,[id]:{error:true}}))}))
    return ()=>{activo=false;cancelar.forEach(fn=>fn())}
  },[ids])
  const h=calcularHistorialPagos(prestamos,cronogramas,hoy)
  const moneda=n=>new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(n)
  const fila=(label,valor,color='text-ink')=><div className="flex items-center justify-between gap-2 py-1.5"><span className="text-xs text-ink-soft">{label}</span><strong className={'text-sm text-right '+color}>{valor}</strong></div>
  return <section className="mb-3 rounded-xl border border-brand/15 bg-brand-soft p-3">
    <h3 className="mb-1 text-xs font-extrabold uppercase tracking-wide text-brand">Historial crediticio</h3>
    {!prestamos.length?<p className="text-sm text-ink-soft">Sin préstamos aprobados registrados.</p>:h.error?<p role="alert" className="text-sm text-danger">No se pudo verificar el historial.</p>:!h.completos?<p className="text-sm text-ink-soft">{prestamos.every(p=>cronogramas[p.id])?'Cronograma incompleto. Revisar historial.':'Consultando historial…'}</p>:<>
      {fila('Préstamos cancelados',h.cerrados.length)}
      {fila('Préstamos activos',h.activos.length)}
      {fila('Cuotas vencidas',h.vencidas.length,h.vencidas.length?'text-danger':'text-ink')}
      {fila('Puntualidad histórica',h.porcentaje===null?'Sin datos':h.porcentaje+'%')}
      {fila('Saldo pendiente',h.saldo===null?'Sin verificar':moneda(h.saldo))}
      {h.revision>0&&fila('Cobros por verificar',moneda(h.revision),'text-gold')}
    </>}
  </section>
}
