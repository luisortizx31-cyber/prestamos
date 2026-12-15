import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '../../../config/firebase'
import { EtiquetaEstadoCliente } from '../../shared/EtiquetaEstadoCliente'
import { BotonExportarExcel } from '../../shared/BotonExportarExcel'
import { ESTADO_CLIENTE_LABELS } from '../../../models/prestamo'
import { useAuth } from '../../../context/AuthContext'
import { reasignarCliente } from '../../../services/clientesService'
import { construirLinkWhatsapp } from '../../../utils/whatsapp'
import { AvatarBusqueda } from '../../shared/AvatarBusqueda'
import { VisorFoto } from '../../shared/VisorFoto'
import { WhatsappIcon } from '../../shared/WhatsappIcon'

function obtenerIniciales(nombre) {
  if (!nombre) return '?'
  const partes = nombre.trim().split(/\s+/)
  const iniciales = partes.length > 1
    ? partes[0][0] + partes[partes.length - 1][0]
    : partes[0].slice(0, 2)
  return iniciales.toUpperCase()
}

export default function TabCobranza() {
  const { usuarioAuth } = useAuth()
  const [clientes, setClientes] = useState([])
  const [comisionistas, setComisionistas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState(null)
  const [busqueda, setBusqueda] = useState('')
  const [expandidos, setExpandidos] = useState(new Set())
  const [limites,setLimites]=useState({})
  const [foto,setFoto]=useState(null)
  const [modoMover,setModoMover]=useState(false)
  const [filtroCartera,setFiltroCartera]=useState('')

  // Reasignar clientes a mano: seleccion con checkbox + destino
  // (otro comisionista o el propio Maestro).
  const [seleccionados, setSeleccionados] = useState(new Set())
  const [destino, setDestino] = useState('')
  const [moviendo, setMoviendo] = useState(false)
  const [errorMover, setErrorMover] = useState(null)
  const [resultadoMover, setResultadoMover] = useState(null)

  async function cargar() {
    setCargando(true)
    setErrorCarga(null)
    try {
      const [snapClientes, snapComisionistas] = await Promise.all([
        getDocs(collection(db, 'clientes')),
        getDocs(query(collection(db, 'usuarios'), where('role', '==', 'collector'))),
      ])
      setClientes(snapClientes.docs.map((d) => ({ id: d.id, ...d.data() })))
      setComisionistas(snapComisionistas.docs.map((d) => ({ id: d.id, ...d.data() })))
    } catch (err) {
      console.error('[TabCobranza]', err)
      setErrorCarga(
        err.code === 'permission-denied'
          ? 'No tienes permiso para ver los clientes.'
          : 'Ocurrio un error al cargar los datos.'
      )
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    cargar()
  }, [])

  // Filtro en vivo por nombre o DNI (instantaneo, sobre los datos ya
  // cargados — no se vuelve a consultar Firestore en cada letra).
  const clientesFiltrados = useMemo(() => {
    const normalizar=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()
    const termino=normalizar(busqueda)
    return clientes.filter(c=>(!filtroCartera||c.comisionistaId===filtroCartera)&&(!termino||[c.nombre,c.dni,c.telefono].some(v=>termino.split(/\s+/).every(palabra=>normalizar(v).includes(palabra)))))
  }, [clientes,busqueda,filtroCartera])

  // Agrupar por comisionista
  const grupos = useMemo(() => {
    const mapa = {}
    comisionistas.forEach((c) => {
      mapa[c.id] = { nombre: c.nombre, fotoUrl:c.fotoUrl, clientes: [] }
    })
    clientesFiltrados.forEach((cl) => {
      if (!mapa[cl.comisionistaId]) {
        mapa[cl.comisionistaId] = {
          nombre: cl.comisionistaId === usuarioAuth?.uid ? 'Tu cartera (Maestro)' : 'Comisionista',
          clientes: [],
        }
      }
      mapa[cl.comisionistaId].clientes.push(cl)
    })
    // Si hay busqueda activa, solo mostramos comisionistas con
    // resultados (para no mostrar grupos vacios mientras se busca).
    return Object.entries(mapa).filter(([id,g])=>(!filtroCartera||id===filtroCartera)&&(!busqueda.trim()||g.clientes.length>0)).sort((a,b)=>a[1].nombre?.localeCompare(b[1].nombre||'','es')||0).map(([id,g])=>[id,{...g,clientes:g.clientes.sort((a,b)=>String(a.nombre||'').localeCompare(String(b.nombre||''),'es'))}])
  }, [comisionistas, clientesFiltrados, busqueda, usuarioAuth,filtroCartera])

  function toggleExpandido(comisionistaId) {
    setExpandidos((prev) => {
      const next = new Set(prev)
      next.has(comisionistaId) ? next.delete(comisionistaId) : next.add(comisionistaId)
      return next
    })
  }

  function toggleSeleccionado(clienteId) {
    setSeleccionados((prev) => {
      const next = new Set(prev)
      next.has(clienteId) ? next.delete(clienteId) : next.add(clienteId)
      return next
    })
    setResultadoMover(null)
  }

  async function handleMover() {
    if (!destino || seleccionados.size === 0) return
    setMoviendo(true)
    setErrorMover(null)
    try {
      const destinoId = destino === 'MAESTRO' ? usuarioAuth.uid : destino
      for (const clienteId of seleccionados) {
        await reasignarCliente(clienteId, destinoId)
      }
      setResultadoMover(
        `${seleccionados.size} cliente${seleccionados.size !== 1 ? 's' : ''} movido${
          seleccionados.size !== 1 ? 's' : ''
        }.`
      )
      setSeleccionados(new Set())
      setDestino('')
      await cargar()
    } catch (err) {
      console.error('[TabCobranza] Error al reasignar:', err)
      setErrorMover('No se pudo mover a alguno de los clientes. Intenta de nuevo.')
    } finally {
      setMoviendo(false)
    }
  }

  if (cargando) {
    return <p className="text-center text-ink-soft py-10">Cargando...</p>
  }

  if (errorCarga) {
    return (
      <div className="rounded-2xl border border-danger/30 bg-danger-soft p-5 text-center">
        <p className="text-danger font-medium">{errorCarga}</p>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-4"><p className="text-xs font-bold uppercase tracking-wide text-brand">Gestión de cartera</p><h2 className="text-xl font-extrabold">Todos los clientes</h2><p className="text-xs text-ink-soft">Consulta las carteras y entra a la ficha de cada cliente.</p></div>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[['Clientes registrados',clientes.length],['Comisionistas',comisionistas.length],['Clientes de mi cartera',clientes.filter(c=>c.comisionistaId===usuarioAuth?.uid).length]].map(([label,n])=><div key={label} className="rounded-xl border border-line bg-surface p-3"><p className="text-xs text-ink-soft">{label}</p><p className="money mt-1 text-xl font-extrabold text-brand">{n}</p></div>)}
      </div>
      <div className="mb-4 space-y-2 rounded-xl border border-line bg-surface p-3">
        <label className="block text-sm font-bold">Buscar cliente<input type="search" value={busqueda} onChange={e=>{setBusqueda(e.target.value);setLimites({})}} placeholder="Nombre, DNI o celular" className="mt-1 w-full rounded-lg border border-line bg-paper p-3 text-sm"/></label>
        <label className="block text-xs font-bold text-ink-soft">Cartera<select value={filtroCartera} onChange={e=>{setFiltroCartera(e.target.value);setLimites({})}} className="mt-1 w-full rounded-lg border border-line bg-paper p-2.5 text-sm"><option value="">Todas las carteras</option><option value={usuarioAuth?.uid||''}>Mi cartera (Maestro)</option>{comisionistas.map(c=><option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <div className="flex flex-wrap items-center gap-2"><p className="flex-1 text-xs text-ink-soft">{clientesFiltrados.length} clientes encontrados</p><button type="button" onClick={()=>{setModoMover(v=>!v);setSeleccionados(new Set());setDestino('')}} disabled={moviendo} className="rounded-lg border border-line px-3 py-2 text-xs font-bold text-brand">{modoMover?'Salir de reasignación':'Reasignar clientes'}</button>
        <BotonExportarExcel
          nombreArchivo="clientes_cobranza"
          nombreHoja="Clientes"
          label="Excel"
          columnas={[
            { header: 'Cliente', key: 'nombre', width: 25 },
            { header: 'DNI', key: 'dni', width: 14 },
            { header: 'Comisionista', key: 'comisionistaNombre', width: 25 },
            { header: 'Estado', key: 'estadoTexto', width: 18 },
          ]}
          filas={clientesFiltrados.map((c) => ({
            ...c,
            comisionistaNombre:
              c.comisionistaId===usuarioAuth?.uid?'Mi cartera (Maestro)':comisionistas.find((com) => com.id === c.comisionistaId)?.nombre || 'Comisionista',
            estadoTexto: ESTADO_CLIENTE_LABELS[c.estado] || c.estado || '',
          }))}
        />
        </div>
      </div>

      {/* Barra de reasignacion: aparece con al menos un cliente elegido */}
      {seleccionados.size > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-brand/30 bg-brand-soft p-3">
          <span className="text-sm font-medium text-ink">
            {seleccionados.size} seleccionado{seleccionados.size !== 1 ? 's' : ''}
          </span>
          <select
            value={destino}
            onChange={(e) => setDestino(e.target.value)}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus-visible:border-brand"
          >
            <option value="">Mover a…</option>
            <option value="MAESTRO">Yo (Maestro)</option>
            {comisionistas
              .filter((c) => c.activo !== false)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
          </select>
          <button
            onClick={handleMover}
            disabled={!destino || moviendo}
            className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {moviendo ? 'Moviendo…' : 'Mover'}
          </button>
          <button
            onClick={() => {
              setSeleccionados(new Set())
              setDestino('')
            }}
            className="rounded-lg border border-line px-3 py-2 text-sm text-ink-soft"
          >
            Cancelar
          </button>
        </div>
      )}

      {errorMover && <p className="mb-3 text-sm text-danger">{errorMover}</p>}
      {resultadoMover && <p className="mb-3 text-sm text-success">{resultadoMover}</p>}

      {grupos.length === 0 && (
        <div className="rounded-2xl border border-dashed border-line p-8 text-center text-ink-soft">
          {busqueda
            ? 'Ningun cliente coincide con la busqueda.'
            : 'Todavia no hay comisionistas registrados.'}
        </div>
      )}

      <div className="space-y-3">
        {grupos.map(([id,g])=>{
          const abierto=!!busqueda.trim()||!!filtroCartera||expandidos.has(id)
          const limite=limites[id]||5
          return <section key={id} className="overflow-hidden rounded-xl border border-line bg-surface">
            <div className="flex items-center gap-3 bg-brand-soft p-3">
              <AvatarBusqueda cliente={g} onVer={setFoto}/>
              <button type="button" aria-expanded={abierto} onClick={()=>toggleExpandido(id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <span className="min-w-0 flex-1"><span className="block text-xs text-ink-soft">{id===usuarioAuth?.uid?'Cartera propia':'Comisionista'}</span><span className="block break-words font-bold text-brand">{g.nombre||'Sin nombre'}</span></span>
                <span className="shrink-0 text-xs font-bold text-brand">{g.clientes.length} clientes</span><span className="rounded-lg border border-brand/20 bg-surface px-2 py-1 text-xs font-bold text-brand">{abierto?'⌃':'Ver ⌄'}</span>
              </button>
            </div>
            {abierto&&<div className="divide-y divide-line">
              {!g.clientes.length&&<p className="p-3 text-sm text-ink-soft">Sin clientes registrados.</p>}
              {g.clientes.slice(0,limite).map(cl=><article key={cl.id} className="flex flex-wrap items-center gap-3 p-3">
                {modoMover&&<input type="checkbox" checked={seleccionados.has(cl.id)} onChange={()=>toggleSeleccionado(cl.id)} aria-label={'Seleccionar a '+cl.nombre} className="h-5 w-5 shrink-0 accent-brand"/>}
                <AvatarBusqueda cliente={cl} onVer={setFoto}/>
                <Link to={'/clientes/'+cl.id} className="min-w-[130px] flex-1"><p className="break-words text-sm font-bold text-ink">{cl.nombre||'Sin nombre'}</p><EtiquetaEstadoCliente estado={cl.estado}/></Link>
                <div className="flex flex-wrap gap-2"><Link to={'/clientes/'+cl.id+'?seccion=prestamos'} className="rounded-lg border border-brand/20 bg-brand-soft px-3 py-2 text-xs font-bold text-brand">Préstamos ›</Link><Link to={'/clientes/'+cl.id} className="rounded-lg bg-brand px-3 py-2 text-xs font-bold text-white">Ver ficha ›</Link>{construirLinkWhatsapp(cl.telefono)&&<a href={construirLinkWhatsapp(cl.telefono)} target="_blank" rel="noopener noreferrer" aria-label={'WhatsApp de '+cl.nombre} className="rounded-lg border border-success/20 bg-success-soft p-2 text-success"><WhatsappIcon className="h-4 w-4"/></a>}</div>
              </article>)}
              {g.clientes.length>5&&<div className="flex flex-wrap items-center gap-2 p-3"><p className="flex-1 text-xs text-ink-soft">Mostrando {Math.min(limite,g.clientes.length)} de {g.clientes.length}</p>{limite<g.clientes.length&&<button type="button" onClick={()=>setLimites(prev=>({...prev,[id]:limite+5}))} className="rounded-lg border border-line px-3 py-2 text-xs font-bold text-brand">Ver 5 más</button>}{limite>5&&<button type="button" onClick={()=>setLimites(prev=>({...prev,[id]:5}))} className="text-xs font-bold text-brand">Mostrar menos</button>}</div>}
            </div>}
          </section>
        })}
      </div>
      {foto&&<VisorFoto url={foto.url} titulo={foto.titulo} onCerrar={()=>setFoto(null)}/>}
    </div>
  )
}
