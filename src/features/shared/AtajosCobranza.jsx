import { Link } from 'react-router-dom'

export function AtajosCobranza({onRecordatorios}){
 return <div className="mb-4 grid grid-cols-2 gap-3">
  <Link to="/cobranza-rapida" className="flex min-w-0 flex-col gap-2 rounded-2xl bg-brand p-3.5 text-left text-white shadow-sm active:scale-[0.98]">
   <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-7 w-7"><path d="M20 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-3"/><path d="M21 8h-6a4 4 0 0 0 0 8h6V8Z"/><path d="M15 12h.01"/></svg>
   <span className="block text-sm font-extrabold leading-tight">Cobranza rápida</span><span className="text-xs text-white/80">Registrar pago ›</span>
  </Link>
  <button type="button" onClick={onRecordatorios} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-brand/20 bg-brand-soft p-3.5 text-left text-brand shadow-sm active:scale-[0.98]">
   <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-7 w-7"><path d="M21 4H3v13h5l4 4v-4h9V4Z"/><path d="M7 8h10M7 12h7"/></svg>
   <span className="block text-sm font-extrabold leading-tight">Recordatorios</span><span className="text-xs">Enviar por WhatsApp ›</span>
  </button>
 </div>
}
