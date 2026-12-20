import { useId } from 'react'

// Misma jerarquía visual y etiqueta accesible para las búsquedas del sistema.
export function BuscadorDestacado({ titulo='Buscar cliente', id, value, onChange, onClear, placeholder='Nombre, DNI o celular', className='', inputMode, autoComplete='off' }) {
  const generado=useId()
  const inputId=id||generado
  return <div className={'min-w-0 rounded-xl border border-brand/20 bg-brand-soft p-2 '+className}>
    <label htmlFor={inputId} className="mb-1.5 block px-1 text-xs font-extrabold uppercase tracking-wide text-brand">{titulo}</label>
    <div className="flex min-h-11 items-center gap-2 rounded-lg border border-brand/40 bg-surface px-3 focus-within:border-brand focus-within:ring-1 focus-within:ring-brand">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-5 w-5 shrink-0 text-brand"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4 4"/></svg>
      <input id={inputId} type="search" autoComplete={autoComplete} inputMode={inputMode} value={value} onChange={onChange} placeholder={placeholder} className={'min-w-0 flex-1 bg-transparent py-2.5 text-base text-ink outline-none focus:!outline-none focus-visible:!outline-none '+(onClear?'[&::-webkit-search-cancel-button]:hidden':'')}/>
      {value&&onClear&&<button type="button" aria-label="Limpiar búsqueda" onClick={onClear} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-brand"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-4 w-4"><path d="m6 6 12 12M18 6 6 18"/></svg></button>}
    </div>
  </div>
}
