import { textoCuotas } from '../../utils/cuotasAnteriores'

// El aviso no impide elegir una cuota posterior.
export function AvisoCuotasAnteriores({ resumen, numero, cargando=false, etapa='cobro', className='' }) {
  if(Number(numero)===1)return null
  if(cargando)return <p role="status" className={'text-xs text-ink-soft '+className}>Verificando cuotas anteriores…</p>
  if(!resumen)return <p role="status" className={'rounded-lg bg-gold-soft p-2 text-xs text-gold '+className}>No se pudieron verificar las cuotas anteriores.</p>
  const {pendientes,porVerificar,saldo,incompleto}=resumen
  if(!pendientes.length&&!porVerificar.length&&!incompleto)return null
  return <div role="status" className={'rounded-xl border border-gold/30 bg-gold-soft p-3 text-gold '+className}>
    <div className="flex items-center gap-2">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0"><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 4h.01"/></svg>
      <p className="text-sm font-extrabold">{pendientes.length?'Cobro fuera de orden':'Revisar cuotas anteriores'}</p>
    </div>
    {pendientes.length>0&&<p className="mt-1 text-xs font-semibold break-words">{etapa==='verificar'?'Se está cobrando':'Cobro de'} la cuota {numero}; aún {pendientes.length===1?'debe la cuota':'debe las cuotas'} {textoCuotas(pendientes)}. <span className="whitespace-nowrap">S/ {saldo.toFixed(2)}</span> pendiente.</p>}
    {porVerificar.length>0&&<p className="mt-1 text-xs break-words">Cuotas anteriores por verificar: {textoCuotas(porVerificar)}.</p>}
    {incompleto&&<p className="mt-1 text-xs">No se pudo comprobar todo el cronograma.</p>}
  </div>
}
