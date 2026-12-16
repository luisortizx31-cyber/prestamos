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
 return <section className="space-y-3 rounded-2xl border border-line bg-surface p-3 sm:p-4">
   <div className="flex flex-wrap items-center justify-between gap-1"><h3 className="text-sm font-extrabold text-brand">Exportar y compartir</h3><p className="text-xs text-ink-soft">{filas.length} registros</p></div>
   <div className="grid grid-cols-2 gap-2"><button type="button" disabled={ocupado||!filas.length} onClick={()=>preparar('excel')} className="flex items-center justify-center gap-2 rounded-xl border border-[#c6e2cf] bg-[#e5f3e9] p-3 text-sm font-bold text-[#17623b] disabled:opacity-40"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0"><path d="M5 3h10l4 4v14H5z M14 3v5h5 M8 11h8v7H8z M8 14h8 M12 11v7"/></svg>Excel</button><button type="button" disabled={ocupado||!filas.length} onClick={()=>preparar('pdf')} className="flex items-center justify-center gap-2 rounded-xl border border-[#efd0cb] bg-[#fbeae7] p-3 text-sm font-bold text-[#a32922] disabled:opacity-40"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0"><path d="M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h8"/></svg>PDF</button></div>
   {ocupado&&<p role="status" className="text-xs">Generando archivo…</p>}
   {archivo&&<div className="space-y-2 rounded-lg border border-line bg-surface p-3"><p className="break-all text-xs font-semibold text-brand">Archivo listo: {archivo.name}</p><div className="grid grid-cols-2 gap-2"><button type="button" onClick={()=>descargarArchivo(archivo)} className="rounded-lg border border-line p-3 text-xs font-bold">Descargar</button><button type="button" onClick={compartir} className="rounded-lg bg-brand p-3 text-xs font-bold text-white">Compartir archivo</button></div></div>}
   {aviso&&<p role="status" className="text-xs text-ink-soft">{aviso}</p>}
   <p className="flex items-center gap-1 text-xs text-ink-soft"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0"><path d="M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6Z M8 12l3 3 5-6"/></svg>Comparte solo con personas autorizadas.</p>
 </section>
}
