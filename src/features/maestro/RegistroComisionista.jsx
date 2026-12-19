import { useState, useRef } from 'react'
import { crearComisionista, buscarComisionistaPorDni } from '../../services/comisionistasService'
import { validarDni, validarPin } from '../../utils/authVirtual'
import { consultarDni } from '../../services/dniLookupService'

/**
 * Modal para registrar un comisionista nuevo. Se abre encima de la
 * pantalla que lo invoca (TabComisionistas.jsx) y siempre vuelve a esa
 * misma pantalla al guardar (onGuardado) o cancelar (onCerrar).
 *
 * @param {object} props
 * @param {Function} props.onCerrar
 * @param {Function} props.onGuardado
 */
export default function RegistroComisionista({ onCerrar, onGuardado }) {
  const [form, setForm] = useState({ nombre: '', dni: '', pin: '', telefono: '', direccion: '' })
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState(null)

  // Validacion de DNI contra RENIEC (VerificaPE), igual que en el
  // registro de clientes: autocompleta el nombre y es solo informativa.
  const consultaDni=useRef({version:0,ultimo:null,nombreAuto:''})
  const [validacionDni, setValidacionDni] = useState(null) // null | 'cargando' | {data} | 'no_encontrado'

  // DNI duplicado: el unico chequeo de esta pantalla que SI bloquea el
  // envio (la validacion RENIEC de arriba es solo informativa).
  const [comisionistaDuplicado, setComisionistaDuplicado] = useState(null)

  function actualizar(campo, valor) {
    setForm((f) => ({ ...f, [campo]: valor }))
  }

  function handleDni(valor) {
    const limpio=valor.replace(/\D/g,'').slice(0,8)
    consultaDni.current.version++
    consultaDni.current.ultimo=null
    const nombreAuto=consultaDni.current.nombreAuto
    consultaDni.current.nombreAuto=''
    setForm(f=>({...f,dni:limpio,nombre:nombreAuto&&f.nombre===nombreAuto?'':f.nombre}))
    setValidacionDni(null)
    setComisionistaDuplicado(null)
  }

  async function handleBlurDni(reintentar=false) {
    const dni=form.dni
    if(dni.length!==8||(!reintentar&&consultaDni.current.ultimo===dni))return
    const version=++consultaDni.current.version
    consultaDni.current.ultimo=dni
    const vigente=()=>consultaDni.current.version===version
    setValidacionDni('cargando')
    try {
      const data=await consultarDni(dni)
      if(vigente()){
        setValidacionDni({data})
        if(data?.fullName){
          consultaDni.current.nombreAuto=data.fullName
          setForm(f=>f.dni===dni&&!f.nombre.trim()?{...f,nombre:data.fullName}:f)
        }
      }
    }catch(err){
      if(vigente())setValidacionDni({error:err.message||'No se pudo consultar el DNI.'})
    }
    try{
      const existente=await buscarComisionistaPorDni(dni)
      if(vigente())setComisionistaDuplicado(existente)
    }catch(err){console.error('No se pudo comprobar DNI duplicado:',err?.code||err?.name)}
  }

  function handlePin(valor) {
    actualizar('pin', valor.replace(/\D/g, '').slice(0, 6))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)

    if (!validarDni(form.dni)) {
      setError('El DNI debe tener 8 digitos.')
      return
    }
    if (!validarPin(form.pin)) {
      setError('El PIN debe tener 6 digitos.')
      return
    }

    setEnviando(true)
    try {
      const existente = await buscarComisionistaPorDni(form.dni)
      if (existente) {
        setComisionistaDuplicado(existente)
        setError(`Ya existe un comisionista registrado con este DNI: ${existente.nombre}.`)
        return
      }
      await crearComisionista(form)
      onGuardado()
    } catch (err) {
      console.error('[RegistroComisionista]', err)
      setError(err.message || 'No se pudo crear el comisionista.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-sm overflow-y-auto rounded-t-3xl bg-paper shadow-xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-4">
          <h1 className="text-lg font-semibold text-ink">Nuevo comisionista</h1>
          <button onClick={onCerrar} className="text-2xl leading-none text-ink-soft px-1">×</button>
        </div>

        <form onSubmit={handleSubmit} className="p-5">
          <div className="mb-1">
            <label className="block text-sm font-medium text-ink mb-1">DNI</label>
            <input
              type="text"
              inputMode="numeric"
              required
              value={form.dni}
              onChange={(e) => handleDni(e.target.value)}
              onBlur={()=>handleBlurDni()}
              placeholder="12345678"
              maxLength={8}
              className="w-full rounded-lg border border-line bg-paper px-3 py-2.5 font-mono text-ink outline-none focus-visible:border-brand"
            />
          </div>

          {/* Validacion informativa - nunca bloquea el formulario */}
          <div className="mb-4 min-h-[1.25rem]">
            {form.dni.length===8&&!validacionDni&&<button type="button" onClick={()=>handleBlurDni()} className="text-xs font-bold text-brand underline">Consultar DNI</button>}
            {validacionDni === 'cargando' && (
              <p className="text-xs text-ink-soft">Verificando DNI...</p>
            )}
            {validacionDni?.error && (
              <div className="space-y-1 text-xs text-warning" role="status">
                <p>{validacionDni.error}</p>
                <button type="button" onClick={()=>handleBlurDni(true)} className="font-bold text-brand underline">Reintentar consulta</button>
              </div>
            )}
            {validacionDni?.data && (
              <p className="text-xs text-success">
                ✓ Nombre encontrado: {validacionDni.data.fullName}
              </p>
            )}
            {comisionistaDuplicado && (
              <p className="text-xs font-medium text-danger">
                ⚠ Este DNI ya esta registrado como "{comisionistaDuplicado.nombre}".
              </p>
            )}
          </div>

          <Campo
            label="Nombre completo"
            value={form.nombre}
            onChange={(v) => actualizar('nombre', v)}
          />

          <div>
            <label className="block text-sm font-medium text-ink mb-1">
              PIN (6 digitos, el comisionista lo usara para entrar)
            </label>
            <input
              type="text"
              inputMode="numeric"
              required
              value={form.pin}
              onChange={(e) => handlePin(e.target.value)}
              placeholder="123456"
              maxLength={6}
              className="w-full rounded-lg border border-line bg-paper px-3 py-2.5 font-mono text-ink outline-none focus-visible:border-brand mb-4"
            />
          </div>

          <Campo
            label="Telefono (opcional)"
            value={form.telefono}
            onChange={(v) => actualizar('telefono', v)}
            required={false}
          />

          <Campo
            label="Direccion (opcional)"
            value={form.direccion}
            onChange={(v) => actualizar('direccion', v)}
            required={false}
          />

          {error && (
            <p className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={enviando || Boolean(comisionistaDuplicado)}
            className="mt-2 w-full rounded-lg bg-brand py-2.5 font-medium text-white disabled:opacity-60"
          >
            {enviando ? 'Creando…' : 'Crear comisionista'}
          </button>
        </form>
      </div>
    </div>
  )
}

function Campo({ label, value, onChange, type = 'text', required = true }) {
  return (
    <div className="mb-4">
      <label className="block text-sm font-medium text-ink">{label}</label>
      <input
        type={type}
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-ink outline-none focus-visible:border-brand"
      />
    </div>
  )
}
