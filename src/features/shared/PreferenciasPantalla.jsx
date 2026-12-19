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
function IconoMenu({tipo}){
 const paths={home:'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-4 M17 3a4 4 0 0 1 0 8',wallet:'M3 6h18v14H3z M3 6l14-3v3 M21 12h-6v4h6',briefcase:'M3 7h18v14H3z M8 7V3h8v4 M3 12h18',clipboard:'M8 5H4v16h16V5h-4 M8 3h8v4H8z M8 12h8 M8 16h8',calendar:'M3 5h18v16H3z M7 2v6 M17 2v6 M3 11h18',message:'M21 4H3v13h5l4 4v-4h9V4Z M7 8h10 M7 12h7',shield:'M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6Z M8 12l3 3 5-6',chart:'M3 3v18h18 M7 17v-6 M12 17V5 M17 17V9',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2'}
 return <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d={paths[tipo]||paths.home}/></svg>
}
export function MenuPantalla({items,activo,onSelect}){
 const [plegado,setPlegado]=useState(false)
 return <aside className={'menu-pc '+(plegado?'menu-plegado':'')} aria-label="Menú principal"><div className="mb-4 flex items-center justify-between gap-2 px-2"><div className="menu-texto"><p className="text-xs tracking-wide text-white/70">GESTIÓN FINANCIERA</p><p className="text-lg font-extrabold">Préstamos Jhairo</p></div><button type="button" title={plegado?'Ampliar menú':'Plegar menú'} aria-label={plegado?'Ampliar menú':'Plegar menú'} onClick={()=>setPlegado(v=>!v)} className="rounded-lg border border-white/20 p-2">☰</button></div><nav className="space-y-1">{items.map((t,i)=><div key={t.id}>{t.grupo&&t.grupo!==items[i-1]?.grupo&&<p className="menu-texto mt-4 mb-1 px-2 text-[10px] font-bold uppercase tracking-wide text-white/60">{t.grupo}</p>}<button title={t.label} type="button" aria-current={activo===t.id?'page':undefined} onClick={()=>onSelect(t.id)} className={'flex w-full items-center gap-2 rounded-lg px-2 py-2.5 text-left text-sm font-semibold '+(activo===t.id?'bg-white/20 text-white':'text-white/80 hover:bg-white/10')}><IconoMenu tipo={t.icono||({inicio:'home',clientes:'users','nuevo-prestamo':'wallet',solicitudes:'clipboard',vencimientos:'calendar',ajustes:'settings'}[t.id])}/><span className="menu-texto flex-1">{t.label}</span>{t.contador>0&&<span className="rounded-full bg-white/20 px-2 text-xs">{t.contador}</span>}</button></div>)}</nav></aside>
}
