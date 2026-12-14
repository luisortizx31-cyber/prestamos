import { useEffect, useState } from 'react'
import { CropeadorFoto } from './CropeadorFoto'
import { comprimirImagen } from '../../utils/imagen'

export function FotoPerfilCliente({fotoUrl, nombre, onGuardar, editable=true, redondo=true}) {
  const [archivo,setArchivo]=useState(null)
  const [ocupado,setOcupado]=useState(false)
  const [error,setError]=useState('')
  const [peso,setPeso]=useState(null)
  const [ver,setVer]=useState(false)
  async function guardar(file){
    setOcupado(true);setError('')
    try{
      const blob=await comprimirImagen(file,{anchoMaximo:800,pesoMaximoBytes:30*1024})
      await onGuardar(blob)
      setPeso(blob.size)
    }catch(e){setError(e.message||'No se pudo guardar la foto.')}
    finally{setOcupado(false);setArchivo(null)}
  }
  async function quitar(){
    if(!window.confirm('¿Quitar la foto del perfil?'))return
    setOcupado(true);setError('')
    try{await onGuardar(null);setPeso(null)}catch{setError('No se pudo quitar la foto.')}finally{setOcupado(false)}
  }
  function elegir(e){const f=e.target.files?.[0];e.target.value='';if(f){setError('');setArchivo(f)}}
  return <div className="flex w-full flex-col items-center gap-2">
    <button type="button" disabled={!fotoUrl} onClick={()=>setVer(true)} aria-label="Ampliar foto de perfil" className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-4 border-surface bg-paper shadow-md">
      {fotoUrl?<img src={fotoUrl} alt="Foto del cliente" className="h-full w-full object-cover"/>:<span className="text-3xl font-extrabold text-ink-soft">{(nombre||'?').trim().charAt(0).toUpperCase()}</span>}
    </button>
    {editable&&<div className="flex flex-wrap justify-center gap-2">
      <label className="cursor-pointer rounded-lg border border-line bg-paper px-3 py-2 text-xs font-semibold text-brand">📷 Cámara<input type="file" accept="image/*" capture="environment" disabled={ocupado} onChange={elegir} className="hidden"/></label>
      <label className="cursor-pointer rounded-lg border border-line bg-paper px-3 py-2 text-xs font-semibold text-brand">{fotoUrl?'Cambiar foto':'Subir foto'}<input type="file" accept="image/*" disabled={ocupado} onChange={elegir} className="hidden"/></label>
      {fotoUrl&&<button type="button" disabled={ocupado} onClick={quitar} className="px-2 text-xs text-danger">Quitar foto</button>}
    </div>}
    {ocupado&&<p role="status" className="text-xs text-brand">Comprimiendo y guardando…</p>}
    {peso!==null&&<p className="text-xs text-ink-soft">Foto optimizada: {(peso/1024).toFixed(1)} KB</p>}
    {error&&<p role="alert" className="text-xs text-danger">{error}</p>}
    {archivo&&<CropeadorFoto archivo={archivo} redondo={redondo} onConfirmar={guardar} onCancelar={()=>setArchivo(null)}/>}
    {ver&&fotoUrl&&<div className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-3 bg-black/90 p-4"><button type="button" onClick={()=>setVer(false)} className="self-end rounded-lg bg-white px-4 py-2 text-black">Cerrar ✕</button><img src={fotoUrl} alt="Foto del cliente" className="max-h-[80vh] max-w-full object-contain"/></div>}
  </div>
}
