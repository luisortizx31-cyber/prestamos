import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { logout } from '../../services/authService'
import { PreferenciasPantalla } from './PreferenciasPantalla'

export function CabeceraCompacta({titulo,subtitulo,onVolver,etiquetaVolver='Volver',cambiarPin=false,mostrarPreferencias=true,mostrarSesion=true,className=''}) {
  const menu=useRef(null)
  const cerrarMenu=()=>{if(menu.current)menu.current.open=false}
  useEffect(()=>{
    const fuera=e=>{if(menu.current&&!menu.current.contains(e.target))menu.current.open=false}
    const teclado=e=>{if(e.key==='Escape'&&menu.current?.open){menu.current.open=false;menu.current.querySelector('summary')?.focus()}}
    document.addEventListener('pointerdown',fuera)
    document.addEventListener('keydown',teclado)
    return ()=>{document.removeEventListener('pointerdown',fuera);document.removeEventListener('keydown',teclado)}
  },[])
  useEffect(()=>{if(menu.current)menu.current.open=false},[titulo])
  return <header className={'flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2.5 '+className}>
    <div className="min-w-0 flex-1">
      <h1 className="break-words text-lg font-extrabold leading-tight text-ink">{titulo}</h1>
      {subtitulo&&<p className="mt-1 break-words text-xs text-ink-soft">{subtitulo}</p>}
    </div>
    <div className="flex shrink-0 items-center gap-2">
      {onVolver&&<button type="button" onClick={()=>{cerrarMenu();onVolver()}} aria-label={etiquetaVolver} className="flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink-soft"><span aria-hidden="true">‹</span> Volver</button>}
      {(mostrarPreferencias||mostrarSesion||cambiarPin)&&<details ref={menu} className="relative">
        <summary title="Más opciones" aria-label="Opciones de pantalla y sesión" className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-lg border border-line text-lg font-bold text-ink-soft [&::-webkit-details-marker]:hidden">⋯</summary>
        <div className="absolute right-0 top-full z-40 mt-2 min-w-[180px] space-y-2 rounded-xl border border-line bg-surface p-3 shadow-lg">
          {mostrarPreferencias&&<><p className="text-xs font-semibold text-ink-soft">Vista de pantalla</p><PreferenciasPantalla compacto/></>}
          {cambiarPin&&<Link to="/cambiar-pin" onClick={cerrarMenu} className="block w-full rounded-lg border border-line px-3 py-2 text-left text-xs font-semibold text-ink-soft">Cambiar PIN</Link>}
          {mostrarSesion&&<button type="button" onClick={()=>{cerrarMenu();logout()}} className="w-full rounded-lg border border-line px-3 py-2 text-left text-xs font-semibold text-ink-soft">Cerrar sesión</button>}
        </div>
      </details>}
    </div>
  </header>
}
