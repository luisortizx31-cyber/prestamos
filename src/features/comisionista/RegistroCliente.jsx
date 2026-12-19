import { useState, useEffect, useRef } from 'react'
import { doc, updateDoc } from 'firebase/firestore'
import { db } from '../../config/firebase'
import { FotoPerfilCliente } from '../shared/FotoPerfilCliente'
import { subirFotoPerfilCliente } from '../../services/storageService'
import { useAuth } from '../../context/AuthContext'
import { crearCliente, buscarClientePorDni, actualizarFotosDni } from '../../services/clientesService'
import { consultarDni } from '../../services/dniLookupService'
import { comprimirImagen } from '../../utils/imageCompress'
import { subirFotoDni } from '../../services/storageService'
import { Campo, CampoFoto } from '../shared/CamposCliente'

/**
 * Modal para registrar un cliente nuevo. Se abre encima de la pantalla
 * que lo invoca (DashboardComisionista.jsx o TabMiCartera.jsx) y
 * siempre vuelve a esa misma pantalla al guardar (onGuardado) o
 * cancelar (onCerrar) - no navega a ninguna ruta.
 *
 * @param {object} props
 * @param {Function} props.onCerrar
 * @param {Function} props.onGuardado
 */
export default function RegistroCliente({ onCerrar, onGuardado }) {
  const { usuarioAuth } = useAuth()
  const [form, setForm] = useState({ nombre: '', dni: '', telefono: '', direccion: '' })
  const [perfilBlob,setPerfilBlob]=useState(null)
  const [perfilPreview,setPerfilPreview]=useState(null)
  useEffect(()=>{if(!perfilBlob){setPerfilPreview(null);return}const url=URL.createObjectURL(perfilBlob);setPerfilPreview(url);return()=>URL.revokeObjectURL(url)},[perfilBlob])
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState(null)

  // Validacion de DNI contra RENIEC (VerificaPE). Devuelve nombre completo
  // real sin enmascarar — se autocompleta directamente en el campo nombre.
  const consultaDni=useRef({version:0,ultimo:null,nombreAuto:''})
  const [validacionDni, setValidacionDni] = useState(null) // null | 'cargando' | {data} | 'no_encontrado'

  // DNI duplicado: el unico chequeo de esta pantalla que SI bloquea el
  // envio (la validacion RENIEC de arriba es solo informativa). Un
  // mismo DNI no puede registrarse dos veces, sin importar que
  // comisionista lo intente.
  const [clienteDuplicado, setClienteDuplicado] = useState(null)

  // Fotos del DNI: se comprimen a WebP en el navegador apenas se
  // seleccionan (no al enviar el formulario), asi el comisionista ve
  // de una si la foto quedo legible antes de registrar al cliente.
  const [fotoFrente, setFotoFrente] = useState(null) // { blob, previewUrl } | null
  const [fotoReverso, setFotoReverso] = useState(null)
  const [comprimiendo, setComprimiendo] = useState(null) // null | 'frente' | 'reverso'

  async function handleFotoDni(lado, archivo) {
    if (!archivo) return
    setComprimiendo(lado)
    try {
      const blob = await comprimirImagen(archivo)
      const previewUrl = URL.createObjectURL(blob)
      const setFoto = lado === 'frente' ? setFotoFrente : setFotoReverso
      setFoto((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl)
        return { blob, previewUrl }
      })
    } catch (err) {
      console.error('[RegistroCliente] Error al comprimir foto DNI:', err)
      setError('No se pudo procesar la foto. Intenta con otra imagen.')
    } finally {
      setComprimiendo(null)
    }
  }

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
    setClienteDuplicado(null)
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
      const existente=await buscarClientePorDni(dni)
      if(vigente())setClienteDuplicado(existente)
    }catch(err){console.error('No se pudo comprobar DNI duplicado:',err?.code||err?.name)}
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)

    // Re-chequeo justo antes de guardar (no solo en el blur) por si el
    // usuario pego el DNI y envio el formulario sin pasar por blur.
    setEnviando(true)
    try {
      const existente = await buscarClientePorDni(form.dni)
      if (existente) {
        setClienteDuplicado(existente)
        setError(`Ya existe un cliente registrado con este DNI: ${existente.nombre}.`)
        return
      }
      const clienteId = await crearCliente({ ...form, comisionistaId: usuarioAuth.uid })

      if(perfilBlob){try{const fotoUrl=await subirFotoPerfilCliente(clienteId,perfilBlob);await updateDoc(doc(db,'clientes',clienteId),{fotoUrl})}catch{alert('Cliente registrado, pero no se pudo guardar su foto de perfil. Puedes subirla desde su ficha.')}}
      // El cliente ya quedo registrado en este punto - si falla la
      // subida de fotos no revertimos el registro, solo avisamos.
      if (fotoFrente || fotoReverso) {
        try {
          const [dniFrenteUrl, dniReversoUrl] = await Promise.all([
            fotoFrente ? subirFotoDni(clienteId, 'frente', fotoFrente.blob) : null,
            fotoReverso ? subirFotoDni(clienteId, 'reverso', fotoReverso.blob) : null,
          ])
          await actualizarFotosDni(clienteId, { dniFrenteUrl, dniReversoUrl })
        } catch (err) {
          console.error('[RegistroCliente] Error al subir fotos del DNI:', err)
          alert(
            'El cliente se registro correctamente, pero las fotos del DNI no se pudieron subir.'
          )
        }
      }

      onGuardado()
    } catch (err) {
      console.error('[RegistroCliente] Error al guardar:', err)
      setError('No se pudo registrar el cliente.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-sm overflow-y-auto rounded-t-3xl bg-paper shadow-xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-4">
          <h1 className="text-lg font-semibold text-ink">Nuevo cliente</h1>
          <button onClick={onCerrar} className="text-2xl leading-none text-ink-soft px-1">×</button>
        </div>

        <form onSubmit={handleSubmit} className="p-5">
          <div className="mb-4"><FotoPerfilCliente fotoUrl={perfilPreview} nombre={form.nombre} onGuardar={async blob=>setPerfilBlob(blob)}/></div>
          <div className="mb-1">
            <label className="block text-sm font-medium text-ink">DNI</label>
            <input
              type="text"
              inputMode="numeric"
              required
              value={form.dni}
              onChange={(e) => handleDni(e.target.value)}
              onBlur={()=>handleBlurDni()}
              maxLength={8}
              placeholder="12345678"
              className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2.5 font-mono text-ink outline-none focus-visible:border-brand"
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
            {clienteDuplicado && (
              <p className="text-xs font-medium text-danger">
                ⚠ Este DNI ya esta registrado como "{clienteDuplicado.nombre}".
              </p>
            )}
          </div>

          <Campo
            label="Nombre completo"
            value={form.nombre}
            onChange={(v) => actualizar('nombre', v)}
          />
          <Campo
            label="Teléfono (opcional)"
            value={form.telefono}
            onChange={(v) => actualizar('telefono', v)}
            required={false}
          />
          <Campo
            label="Dirección (opcional)"
            value={form.direccion}
            onChange={(v) => actualizar('direccion', v)}
            required={false}
          />

          <div className="mb-4 grid grid-cols-2 gap-3">
            <CampoFoto
              label="DNI - Frente"
              foto={fotoFrente}
              cargando={comprimiendo === 'frente'}
              onSeleccionar={(archivo) => handleFotoDni('frente', archivo)}
            />
            <CampoFoto
              label="DNI - Reverso"
              foto={fotoReverso}
              cargando={comprimiendo === 'reverso'}
              onSeleccionar={(archivo) => handleFotoDni('reverso', archivo)}
            />
          </div>

          {error && (
            <p className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={enviando || Boolean(clienteDuplicado) || Boolean(comprimiendo)}
            className="mt-2 w-full rounded-lg bg-brand py-2.5 font-medium text-white disabled:opacity-60"
          >
            {enviando ? 'Guardando…' : 'Registrar cliente'}
          </button>
        </form>
      </div>
    </div>
  )
}
