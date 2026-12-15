import {useState} from 'react'
import {crearExcelRecordatorios,crearPdfRecordatorios,descargarArchivo} from '../../services/exportarRecordatorios'
export function ExportarRecordatorios({titulo,fecha,filas,historial}){
 const [archivo,setArchivo]=useState(null)
 const [ocupado,setOcupado]=useState(false)
 const [aviso,setAviso]=useState('')
 async function preparar(tipo){
   if(ocupado||!filas.length)return
   setOcupado(true);setAviso('');setArchivo(null)
   try{
     const datos={titulo,fecha,filas,historial}
     const nuevo=tipo==='pdf'?crearPdfRecordatorios(datos):await crearExcelRecordatorios(datos)
     setArchivo(nuevo)
   }catch(e){console.error(e);setAviso('No se pudo generar el archivo. Intenta nuevamente.')}
   finally{setOcupado(false)}
 }
 async function compartir(){
   if(!archivo)return
   if(!navigator.share||!navigator.canShare?.({files:[archivo]})){setAviso('Este navegador no admite compartir archivos. Descárgalo y adjúntalo manualmente.');return}
   try{await navigator.share({files:[archivo],title:titulo})}
   catch(e){if(e.name!=='AbortError')setAviso('No se pudo compartir. Puedes descargar el archivo y adjuntarlo.')}
 }
 return <section className="space-y-3 rounded-xl border border-line bg-paper p-3">
   <div><h3 className="text-sm font-bold text-brand">Exportar y compartir</h3><p className="text-xs text-ink-soft">{titulo} · {filas.length} registros. Incluye todos los resultados del filtro, no solo los visibles en la primera página.</p></div>
   <div className="grid grid-cols-2 gap-2"><button type="button" disabled={ocupado||!filas.length} onClick={()=>preparar('excel')} className="rounded-lg border border-brand/30 bg-surface p-3 text-sm font-bold text-brand disabled:opacity-40">▤ Excel (.xlsx)</button><button type="button" disabled={ocupado||!filas.length} onClick={()=>preparar('pdf')} className="rounded-lg border border-brand/30 bg-surface p-3 text-sm font-bold text-brand disabled:opacity-40">▧ PDF (.pdf)</button></div>
   {ocupado&&<p role="status" className="text-xs">Generando archivo…</p>}
   {archivo&&<div className="space-y-2 rounded-lg border border-line bg-surface p-3"><p className="break-all text-xs font-semibold text-brand">Archivo listo: {archivo.name}</p><div className="grid grid-cols-2 gap-2"><button type="button" onClick={()=>descargarArchivo(archivo)} className="rounded-lg border border-line p-3 text-xs font-bold">Descargar</button><button type="button" onClick={compartir} className="rounded-lg bg-brand p-3 text-xs font-bold text-white">Compartir archivo</button></div></div>}
   {aviso&&<p role="status" className="text-xs text-ink-soft">{aviso}</p>}
   <p className="text-xs text-ink-soft">Contiene información financiera privada. Compártela únicamente con personas autorizadas. No incluye DNI ni celulares.</p>
 </section>
}
