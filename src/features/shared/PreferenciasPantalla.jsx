import { createContext,useContext,useEffect,useState } from 'react'
const Contexto=createContext({modo:'auto',setModo:()=>{}})
const clave='prestamos:preferenciaPantalla'
const opciones=[['auto','Automática','Se adapta al ancho de tu pantalla.'],['movil','Celular','Vista compacta y tarjetas verticales.'],['pc','Computadora','Panel amplio y navegación lateral cuando hay espacio.']]
export function PantallaProvider({children}){
 const [modo,setModo]=useState(()=>{try{const v=localStorage.getItem(clave);return opciones.some(o=>o[0]===v)?v:'auto'}catch{return 'auto'}})
 useEffect(()=>{document.documentElement.dataset.vista=modo;try{localStorage.setItem(clave,modo)}catch{}},[modo])
 return <Contexto.Provider value={{modo,setModo}}>{children}</Contexto.Provider>
}
export function PreferenciasPantalla({compacto=false}){
 const {modo,setModo}=useContext(Contexto)
 if(compacto)return <label className="flex items-center gap-1 text-xs text-ink-soft"><span className="sr-only">Vista de pantalla</span><select aria-label="Vista de pantalla" value={modo} onChange={e=>setModo(e.target.value)} className="max-w-[110px] rounded-lg border border-line bg-surface px-2 py-2">{opciones.map(([id,n])=><option key={id} value={id}>{n}</option>)}</select></label>
 return <section className="rounded-2xl border border-line bg-surface p-4 space-y-3"><h3 className="font-bold text-ink">Preferencias de pantalla</h3><p className="text-xs text-ink-soft">La elección se guarda solo en este navegador.</p><div className="grid gap-2">{opciones.map(([id,n,d])=><button key={id} type="button" aria-pressed={modo===id} onClick={()=>setModo(id)} className={'rounded-xl border p-3 text-left '+(modo===id?'border-brand bg-brand-soft text-brand':'border-line bg-paper')}><span className="block font-bold">{modo===id?'✓ ':''}{n}</span><span className="block text-xs text-ink-soft">{d}</span></button>)}</div></section>
}
export function MenuPantalla({items,activo,onSelect}){
 return <aside className="menu-pc" aria-label="Menú principal"><div className="mb-6 px-3"><p className="text-[10px] tracking-widest text-white/70">GESTIÓN FINANCIERA</p><p className="text-xl font-extrabold">Préstamos Jhairo</p></div><nav className="space-y-1">{items.map(t=><button key={t.id} type="button" aria-current={activo===t.id?'page':undefined} onClick={()=>onSelect(t.id)} className={'w-full rounded-lg px-3 py-3 text-left text-sm font-semibold '+(activo===t.id?'bg-white/20 text-white':'text-white/80 hover:bg-white/10')}>{t.icon||'›'} <span className="ml-2">{t.label}</span></button>)}</nav></aside>
}
