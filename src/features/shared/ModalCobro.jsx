import { AvisoCuotasAnteriores } from './AvisoCuotasAnteriores'
import { resumirCuotasAnteriores } from '../../utils/cuotasAnteriores'
import { useRole } from '../../hooks/useRole'
import { useState, useEffect, useRef, useCallback } from 'react'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '../../config/firebase'
import {
  registrarPagoConValidacionYape,
  registrarPagoEfectivo,
  existeCodigoYape,
  consultarCuotasParaAviso,
  CodigoYapeDuplicadoError,
  METODO_PAGO,
} from '../../services/yapeValidationService'

/**
 * @param {object} props
 * @param {object} props.cuota          { id, numero, monto, montoPagado, fechaVencimiento, ... }
 * @param {string} props.prestamoId
 * @param {string} props.comisionistaId
 * @param {string} props.clienteId      necesario para recalcular el estado del cliente tras el pago
 * @param {Function} props.onCerrar     se llama al cancelar O al pagar con exito
 */
export function ModalCobro({ cuota, prestamoId, comisionistaId, clienteId, onCerrar }) {
  // Saldo real que le queda a la cuota: si ya tuvo un abono parcial
  // antes (cuota.montoPagado), solo falta la diferencia — el cliente
  // puede pagar eso de a poco, no necesariamente todo junto.
  const {esMaestro}=useRole()
  const montoPendiente = Math.round((cuota.monto - (cuota.montoPagado || 0)) * 100) / 100

  const [metodo, setMetodo] = useState(null)
  const [codigo, setCodigo] = useState('')
  const [montoTexto, setMontoTexto] = useState(String(montoPendiente))
  const [verificando, setVerificando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [advertencia, setAdvertencia] = useState(null)
  const [resultado, setResultado] = useState(null)
  const [cliente, setCliente] = useState({nombre:cuota.clienteNombre||'',dni:cuota.clienteDni||''})
  const [resumenAnterior,setResumenAnterior]=useState(null)
  const [cargandoAnteriores,setCargandoAnteriores]=useState(Number(cuota.numero)>1)
  useEffect(()=>{
    let activo=true
    setResumenAnterior(null)
    if(Number(cuota.numero)===1){setCargandoAnteriores(false);return}
    setCargandoAnteriores(true)
    consultarCuotasParaAviso(prestamoId,comisionistaId).then(cuotas=>{if(activo)setResumenAnterior(resumirCuotasAnteriores(cuotas,cuota.numero))}).catch(()=>{if(activo)setResumenAnterior(null)}).finally(()=>{if(activo)setCargandoAnteriores(false)})
    return ()=>{activo=false}
  },[prestamoId,comisionistaId,cuota.numero])
  const bloqueo=useRef(false)
  const consultaCodigo=useRef(0)
  useEffect(()=>{
    let activo=true
    if(clienteId&&(!cuota.clienteNombre||!cuota.clienteDni)){
      getDoc(doc(db,'clientes',clienteId)).then(snap=>{if(activo&&snap.exists()){const datos=snap.data();setCliente({nombre:datos.nombre||cuota.clienteNombre||'',dni:datos.dni||cuota.clienteDni||''})}}).catch(()=>{})
    }
    return ()=>{activo=false}
  },[clienteId,cuota.clienteNombre,cuota.clienteDni])

  const montoIngresado = Number(montoTexto)
  const montoValido =
    montoTexto.trim() !== '' && montoIngresado > 0 && montoIngresado <= montoPendiente + 0.01
  const esAbonoParcial = montoValido && montoIngresado < montoPendiente - 0.01
  const saldoRestante = Math.max(0, Math.round((montoPendiente - montoIngresado) * 100) / 100)

  const fechaVenc = cuota.fechaVencimiento?.toDate
    ? cuota.fechaVencimiento.toDate()
    : new Date(cuota.fechaVencimiento)

  const verificarRapido = useCallback(async (val) => {
    const consulta=++consultaCodigo.current
    setAdvertencia(null)
    if (val.length < 4) { setVerificando(false); return }
    setVerificando(true)
    try {
      const existe = await existeCodigoYape(val)
      if(consulta===consultaCodigo.current)setAdvertencia(existe ? 'Este código Yape ya fue registrado anteriormente.' : null)
    } catch {
      // La transacción vuelve a verificar el código.
    } finally {
      if(consulta===consultaCodigo.current)setVerificando(false)
    }
  }, [])

  function handleCodigo(val) {
    setCodigo(val)
    verificarRapido(val.trim())
  }

  async function confirmar() {
    if (bloqueo.current||cargandoAnteriores||!montoValido||!metodo||resultado||
       (metodo===METODO_PAGO.YAPE&&(!codigo.trim()||advertencia||verificando))) return
    bloqueo.current=true
    setEnviando(true)
    try {
      const datos={prestamoId,cuotaId:cuota.id,comisionistaId,clienteId,monto:montoIngresado}
      const registro=metodo===METODO_PAGO.YAPE
        ? await registrarPagoConValidacionYape({...datos,codigoYape:codigo.trim()})
        : await registrarPagoEfectivo(datos)
      // Mostrar éxito únicamente después de que la transacción haya terminado.
      setResultado({exito:true,directo:registro.directo===true,monto:montoIngresado,metodo,fecha:new Date()})
    } catch (err) {
      const duplicado=err instanceof CodigoYapeDuplicadoError
      if(!duplicado)console.error('[ModalCobro]',err)
      setResultado({exito:false,duplicado,monto:montoIngresado,metodo})
    } finally {
      bloqueo.current=false
      setEnviando(false)
    }
  }

  if(resultado)return <ResultadoCobro resultado={resultado} cliente={cliente} cuota={cuota} resumenAnterior={resumenAnterior} onCerrar={onCerrar} onCorregir={()=>{setResultado(null);setCodigo('');setAdvertencia(null);setVerificando(false);consultaCodigo.current++}}/>

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label="Registrar cobro" className="max-h-[95dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-surface p-6 pb-10 shadow-xl">
        <div className="flex items-start justify-between mb-5">
          <div>
            <p className="text-xs text-ink-soft uppercase tracking-wide">Registrar cobro</p>
            {cliente.nombre&&<p className="mt-1 break-words text-sm font-bold text-brand">{cliente.nombre}</p>}
            <p className="money text-xl font-bold text-ink">
              Cuota {cuota.numero} · S/ {montoPendiente.toFixed(2)}
            </p>
            {cuota.montoPagado > 0 && (
              <p className="text-xs text-brand">
                Ya abono S/ {cuota.montoPagado.toFixed(2)} de S/ {cuota.monto.toFixed(2)}
              </p>
            )}
            <p className="text-sm text-ink-soft">{formatFecha(fechaVenc)}</p>
          </div>
          <button type="button" disabled={enviando} aria-label="Cerrar registro de cobro" onClick={()=>{if(!bloqueo.current)onCerrar()}} className="text-2xl leading-none text-ink-soft px-1">×</button>
        </div>

        <AvisoCuotasAnteriores numero={cuota.numero} resumen={resumenAnterior} cargando={cargandoAnteriores} className="mb-3"/>
        <div className="mb-5">
          <label className="block text-sm font-medium text-ink mb-1">Monto a cobrar ahora</label>
          <div className="flex items-center gap-2 rounded-xl border border-line bg-paper px-4 py-3 focus-within:border-brand">
            <span className="text-ink-soft">S/</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={montoTexto}
              disabled={enviando}
              onChange={(e) => setMontoTexto(e.target.value)}
              className="money w-full bg-transparent text-lg font-semibold text-ink outline-none"
            />
          </div>
          {!montoValido && (
            <p className="mt-1.5 text-xs text-danger">
              Ingresa un monto mayor a 0 y hasta S/ {montoPendiente.toFixed(2)}.
            </p>
          )}
          {esAbonoParcial && (
            <p className="mt-1.5 text-xs text-brand">
              Es un abono parcial: quedara un saldo de S/ {saldoRestante.toFixed(2)} pendiente
              — la cuota no se marca como cobrada todavia, pero tampoco aparecera como morosa.
            </p>
          )}
        </div>

        {!metodo && (
          <div className="space-y-3">
            <p className="text-sm font-medium text-ink mb-1">¿Como pago el cliente?</p>
            <button
              onClick={() => setMetodo(METODO_PAGO.YAPE)}
              className="w-full flex items-center gap-4 rounded-2xl border-2 border-line bg-paper p-4 text-left active:border-brand transition-colors"
            >
              <span className="text-2xl">📱</span>
              <div>
                <p className="font-semibold text-ink">Yape</p>
                <p className="text-xs text-ink-soft">Requiere codigo de operacion</p>
              </div>
            </button>
            <button
              onClick={() => setMetodo(METODO_PAGO.EFECTIVO)}
              className="w-full flex items-center gap-4 rounded-2xl border-2 border-line bg-paper p-4 text-left active:border-brand transition-colors"
            >
              <span className="text-2xl">💵</span>
              <div>
                <p className="font-semibold text-ink">Efectivo</p>
                <p className="text-xs text-ink-soft">Sin código de operación</p>
              </div>
            </button>
          </div>
        )}

        {metodo === METODO_PAGO.YAPE && (
          <div>
            <button
              disabled={enviando}
              onClick={() => { setMetodo(null); setCodigo(''); consultaCodigo.current++;setVerificando(false);setAdvertencia(null) }}
              className="mb-4 text-sm text-ink-soft flex items-center gap-1"
            >
              ← Cambiar metodo
            </button>
            <label className="block text-sm font-medium text-ink mb-1">
              Codigo de operacion Yape
            </label>
            <input
              type="text"
              autoFocus
              value={codigo}
              disabled={enviando}
              onChange={(e) => handleCodigo(e.target.value)}
              placeholder="Ingresa el codigo del comprobante"
              className="w-full rounded-xl border border-line bg-paper px-4 py-3 font-mono text-ink outline-none focus-visible:border-brand text-base"
            />
            {verificando && <p className="mt-2 text-xs text-ink-soft">Verificando...</p>}
            {advertencia && !verificando && (
              <p className="mt-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                ⚠ {advertencia}
              </p>
            )}
            <p className="mt-3 text-xs text-ink-soft">
              {esMaestro?'Confirma que recibiste el dinero. El cobro se aplicará directamente, sin otra aprobación.':'El cobro quedará por verificar hasta que el administrador confirme que el dinero llegó a caja.'}
            </p>
            <button
              onClick={confirmar}
              disabled={!codigo.trim() || !!advertencia || verificando || enviando || !montoValido || cargandoAnteriores}
              className="mt-3 w-full rounded-xl bg-brand py-3.5 font-semibold text-white disabled:opacity-50 active:scale-[0.99] transition-transform"
            >
              {enviando ? 'Registrando...' : esMaestro ? 'Confirmar cobro Yape' : 'Registrar cobro Yape'}
            </button>
          </div>
        )}

        {metodo === METODO_PAGO.EFECTIVO && (
          <div>
            <button
              disabled={enviando}
              onClick={() => setMetodo(null)}
              className="mb-4 text-sm text-ink-soft flex items-center gap-1"
            >
              ← Cambiar metodo
            </button>
            <p className="mb-3 text-xs text-ink-soft">
              {esMaestro?'Confirma que recibiste el efectivo. El cobro se aplicará directamente.':'El cobro quedará por verificar hasta que entregues el efectivo y el administrador lo confirme en caja.'}
            </p>
            <button
              onClick={confirmar}
              disabled={enviando || !montoValido || cargandoAnteriores}
              className="w-full rounded-xl bg-brand py-3.5 font-semibold text-white disabled:opacity-50 active:scale-[0.99] transition-transform"
            >
              {enviando ? 'Registrando...' : esMaestro ? 'Confirmar cobro en efectivo' : 'Registrar cobro en efectivo'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function ResultadoCobro({resultado,cliente,cuota,resumenAnterior,onCerrar,onCorregir}){
  const {exito,directo,duplicado,monto,metodo,fecha}=resultado
  const titulo=exito?(directo?'Cobro realizado con éxito':'Cobro registrado con éxito'):'No se pudo registrar el pago'
  const detalle=exito?(directo?'Pago confirmado':'Pendiente de verificación del maestro'):(duplicado?'Código Yape duplicado. Revisa el comprobante.':'Revisa el estado de la cuota antes de intentar cobrar nuevamente.')
  const moneda=new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(monto)
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/60 p-4 backdrop-blur-sm">
    <section role="dialog" aria-modal="true" aria-labelledby="titulo-resultado-cobro" className="max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-3xl border border-line bg-surface p-5 shadow-2xl">
      <div className="space-y-2 text-center" role={exito?'status':'alert'}>
        <div className={'mx-auto flex h-16 w-16 items-center justify-center rounded-full '+(exito?'bg-success-soft text-success':'bg-danger-soft text-danger')}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-9 w-9">{exito?<path d="m5 12 4 4L19 6"/>:<><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/></>}</svg>
        </div>
        <h2 id="titulo-resultado-cobro" className={'text-xl font-extrabold leading-tight '+(exito?'text-brand':'text-danger')}>{titulo}</h2>
        <p className={'text-sm font-semibold '+(exito?(directo?'text-success':'text-gold'):'text-ink-soft')}>{detalle}</p>
      </div>
      <div className="mt-4 rounded-2xl border border-line bg-paper p-3.5">
        <div className="border-b border-line pb-3">
          <p className="text-xs text-ink-soft">Cliente</p>
          <p className="mt-0.5 break-words text-base font-extrabold text-ink">{cliente.nombre||'Nombre no disponible'}</p>
          <p className="mt-1 text-sm text-ink-soft">DNI: {cliente.dni||'No disponible'}</p>
        </div>
        <div className="py-3 text-center">
          <p className="text-xs font-medium text-ink-soft">{exito?'Monto registrado':'Monto ingresado'}</p>
          <p className={'money text-3xl font-extrabold '+(exito?'text-brand':'text-ink')}>{moneda}</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-1 border-t border-line pt-3 text-sm"><span className="font-semibold text-ink">Cuota {cuota.numero}</span><span className="rounded-md bg-surface px-2 py-1 font-semibold text-brand">{metodo===METODO_PAGO.YAPE?'Yape':'Efectivo'}</span></div>
        {fecha&&<p className="mt-2 text-center text-xs text-ink-soft">{fecha.toLocaleString('es-PE',{timeZone:'America/Lima',dateStyle:'short',timeStyle:'short'})}</p>}
      </div>
      {exito&&<AvisoCuotasAnteriores numero={cuota.numero} resumen={resumenAnterior} className="mt-3"/>}
      {duplicado&&<button type="button" onClick={onCorregir} className="mt-4 w-full rounded-xl border border-line bg-surface p-3 text-sm font-bold text-brand">Corregir código</button>}
      <button type="button" autoFocus onClick={onCerrar} className="mt-3 w-full rounded-xl bg-brand p-3.5 text-sm font-extrabold text-white">{exito?'Aceptar':'Volver a la lista'}</button>
    </section>
  </div>
}

function formatFecha(fecha) {
  if (!fecha) return '—'
  return new Date(fecha).toLocaleDateString('es-PE', {
    day: '2-digit', month: 'short', year: 'numeric',
  })
}
