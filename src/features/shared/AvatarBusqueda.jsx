function AvatarBusqueda({cliente,onVer}) {
  const iniciales=(cliente.nombre||'?').trim().split(/\s+/).filter(Boolean).slice(0,2).map(n=>n[0].toUpperCase()).join('')||'?'
  return <button type="button" disabled={!cliente.fotoUrl} aria-label={'Ampliar foto de '+(cliente.nombre||'cliente')} onClick={()=>onVer({url:cliente.fotoUrl,titulo:cliente.nombre})} className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-brand/10 bg-brand-soft text-sm font-bold text-brand">{iniciales}{cliente.fotoUrl&&<img src={cliente.fotoUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" onError={e=>{e.currentTarget.style.display='none'}}/>}</button>
}
export { AvatarBusqueda }
