import { useState, useCallback, useRef } from 'react'
import { solicitarRecalendarizacion, fechaRecalendarizada, DIAS_POR_TIPO_CUOTA } from '../../services/recalendarizacionService'
import { diaFinanciero } from '../../utils/historialPagos'
import {
  existeCodigoYape,
  CodigoYapeDuplicadoError,
  METODO_PAGO,
} from '../../services/yapeValidationService'

/**
 * @param {object} props
 * @param {object} props.prestamo       necesita montoInteres, tipoCuota
 * @param {string} props.prestamoId
 * @param {string} props.comisionistaId dueño del cliente
 * @param {string} props.clienteId
 * @param {Function} props.onCerrar     se llama al cancelar O al confirmar con exito
 */
export function ModalRecalendarizar({ prestamo, prestamoId, cuota, cuotasPendientes, comisionistaId, clienteId, onCerrar }) {
  const [metodo, setMetodo] = useState(null)
  const [codigo, setCodigo] = useState('')
  const [verificando, setVerificando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [advertencia, setAdvertencia] = useState(null)
  const [error, setError] = useState(null)

  const bloqueo=useRef(false)
  const montoInteres = Number(prestamo?.montoInteres || 0)
  const dias = DIAS_POR_TIPO_CUOTA[prestamo?.tipoCuota]
  const fechaActual=diaFinanciero(cuota?.fechaVencimiento)
  const nuevaFecha=fechaRecalendarizada(cuota?.fechaVencimiento,prestamo?.tipoCuota)
  const nuevoDia=diaFinanciero(nuevaFecha)
  const formatoDia=v=>v?v.split('-').reverse().join('/'):'Sin verificar'
  const disponible=!!cuota?.id&&cuota?.numero!=null&&!!fechaActual&&!!nuevoDia&&Number.isFinite(montoInteres)&&montoInteres>0
  const sigueVencida=nuevoDia&&nuevoDia<diaFinanciero(new Date())

  const verificarRapido = useCallback(async (val) => {
    if (val.length < 4) { setAdvertencia(null); return }
    setVerificando(true)
    try {
      const existe = await existeCodigoYape(val)
      setAdvertencia(existe ? 'Este codigo Yape ya fue registrado anteriormente.' : null)
    } catch {
      // silencioso — la garantia real esta en la transaccion al confirmar
    } finally {
      setVerificando(false)
    }
  }, [])

  function handleCodigo(val) {
    setCodigo(val)
    setError(null)
    verificarRapido(val.trim())
  }

  async function confirmar() {
    if(bloqueo.current||!disponible||!metodo||(metodo===METODO_PAGO.YAPE&&(!codigo.trim()||advertencia||verificando)))return
    bloqueo.current=true
    setError(null)
    setEnviando(true)
    try {
      await solicitarRecalendarizacion({
        prestamoId,
        clienteId,
        comisionistaId,
        metodoPago: metodo,
        codigoYape: metodo === METODO_PAGO.YAPE ? codigo.trim() : null,
        vistaPrevia:{cuotaId:cuota.id,nuevaFecha:nuevaFecha.getTime(),monto:montoInteres,tipoCuota:prestamo.tipoCuota},
      })
      onCerrar()
    } catch (err) {
      if (err instanceof CodigoYapeDuplicadoError) {
        setError('Codigo Yape duplicado: este comprobante ya fue registrado.')
      } else {
        console.error('[ModalRecalendarizar]', err)
        setError(err.message || 'No se pudo registrar el pago. Intenta de nuevo.')
      }
    } finally {
      bloqueo.current=false
      setEnviando(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 backdrop-blur-sm">
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-surface p-4 pb-6 shadow-xl sm:p-6">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-brand">Recalendarizar préstamo</h2>
          <button type="button" disabled={enviando} onClick={onCerrar} aria-label="Cerrar" className="flex h-10 w-10 items-center justify-center rounded-lg text-2xl text-ink-soft disabled:opacity-50">×</button>
        </div>
        <section className="mb-3 space-y-2 rounded-xl border border-brand/20 bg-brand-soft p-3">
          <div className="flex items-center justify-between gap-2">
            <div><p className="text-xs text-brand">Interés a cobrar</p><p className="money text-xl font-extrabold text-brand">S/ {montoInteres.toFixed(2)}</p></div>
            <span className="rounded-lg bg-surface px-3 py-2 text-sm font-extrabold text-brand">Cuota {cuota?.numero??'—'}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-brand/20 pt-2">
            <div><p className="text-xs text-ink-soft">Vencimiento actual</p><p className="text-sm font-bold text-ink">{formatoDia(fechaActual)}</p></div>
            <div><p className="text-xs text-brand">Nuevo vencimiento</p><p className="text-sm font-extrabold text-brand">{formatoDia(nuevoDia)}</p></div>
          </div>
          {disponible&&<p className="text-xs text-brand">+{dias} días · {cuotasPendientes?cuotasPendientes+' cuota(s) pendientes se desplazan':'Se desplazan las cuotas pendientes'}</p>}
          {sigueVencida&&<p className="rounded-lg bg-gold-soft px-2 py-1.5 text-xs font-semibold text-gold">La nueva fecha seguirá vencida.</p>}
        </section>
        <p className="mb-3 text-xs text-ink-soft">Solo interés; el capital no disminuye. Fechas sujetas a aprobación del maestro.</p>
        {!disponible&&<p role="alert" className="mb-3 rounded-lg bg-danger-soft p-3 text-sm text-danger">No se pudo verificar la cuota y su nuevo vencimiento. Cierra y vuelve a intentar.</p>}

        {disponible && !metodo && (
          <div className="space-y-3">
            <p className="text-sm font-medium text-ink mb-1">¿Cómo pagó el cliente?</p>
            <button
              onClick={() => setMetodo(METODO_PAGO.YAPE)}
              className="w-full flex items-center gap-4 rounded-2xl border-2 border-line bg-paper p-3 text-left active:border-brand transition-colors"
            >
              <span className="text-2xl">📱</span>
              <div>
                <p className="font-semibold text-ink">Yape</p>
                <p className="text-xs text-ink-soft">Requiere codigo de operacion</p>
              </div>
            </button>
            <button
              onClick={() => setMetodo(METODO_PAGO.EFECTIVO)}
              className="w-full flex items-center gap-4 rounded-2xl border-2 border-line bg-paper p-3 text-left active:border-brand transition-colors"
            >
              <span className="text-2xl">💵</span>
              <div>
                <p className="font-semibold text-ink">Efectivo</p>
                <p className="text-xs text-ink-soft">Sin código de operación</p>
              </div>
            </button>
          </div>
        )}

        {disponible && metodo === METODO_PAGO.YAPE && (
          <div>
            <button
              disabled={enviando}
              onClick={() => { setMetodo(null); setCodigo(''); setError(null); setAdvertencia(null) }}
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
              disabled={enviando}
              value={codigo}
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
            {error && (
              <p className="mt-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}
            <button
              onClick={confirmar}
              disabled={!codigo.trim() || !!advertencia || verificando || enviando}
              className="mt-3 w-full rounded-xl bg-brand py-3.5 font-semibold text-white disabled:opacity-50 active:scale-[0.99] transition-transform"
            >
              {enviando ? 'Enviando...' : 'Enviar solicitud al administrador'}
            </button>
          </div>
        )}

        {disponible && metodo === METODO_PAGO.EFECTIVO && (
          <div>
            <button
              disabled={enviando}
              onClick={() => { setMetodo(null); setError(null) }}
              className="mb-4 text-sm text-ink-soft flex items-center gap-1"
            >
              ← Cambiar metodo
            </button>
            <div className="rounded-2xl bg-paper border border-line p-4 mb-4 text-center">
              <p className="text-sm text-ink-soft mb-1">Monto de interes en efectivo</p>
              <p className="money text-3xl font-bold text-ink">S/ {montoInteres.toFixed(2)}</p>
            </div>
            {error && (
              <p className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}
            <button
              onClick={confirmar}
              disabled={enviando}
              className="w-full rounded-xl bg-brand py-3.5 font-semibold text-white disabled:opacity-50 active:scale-[0.99] transition-transform"
            >
              {enviando ? 'Enviando...' : 'Enviar solicitud al administrador'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
