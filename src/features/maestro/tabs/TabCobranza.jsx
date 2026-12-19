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
  const destinoId = destino === 'MAESTRO' ? usuarioAuth?.uid : destino
  const excluirDestino = modoMover && !!destinoId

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
    return clientes.filter(c=>(!excluirDestino||c.comisionistaId!==destinoId)&&(!filtroCartera||c.comisionistaId===filtroCartera)&&(!termino||[c.nombre,c.dni,c.telefono].some(v=>termino.split(/\s+/).every(palabra=>normalizar(v).includes(palabra)))))
  }, [clientes,busqueda,filtroCartera,excluirDestino,destinoId])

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
    return Object.entries(mapa).filter(([id,g])=>(!excluirDestino||id!==destinoId)&&(!filtroCartera||id===filtroCartera)&&(!(busqueda.trim()||modoMover)||g.clientes.length>0)).sort((a,b)=>a[1].nombre?.localeCompare(b[1].nombre||'','es')||0).map(([id,g])=>[id,{...g,clientes:g.clientes.sort((a,b)=>String(a.nombre||'').localeCompare(String(b.nombre||''),'es'))}])
  }, [comisionistas, clientesFiltrados, busqueda, usuarioAuth,filtroCartera,modoMover,excluirDestino,destinoId])

  function toggleExpandido(comisionistaId) {
    setExpandidos((prev) => {
      const next = new Set(prev)
      next.has(comisionistaId) ? next.delete(comisionistaId) : next.add(comisionistaId)
      return next
    })
  }

  function toggleSeleccionado(clienteId) {
    if (moviendo || (excluirDestino && clientes.some(c=>c.id===clienteId&&c.comisionistaId===destinoId))) return
    setSeleccionados((prev) => {
      const next = new Set(prev)
      next.has(clienteId) ? next.delete(clienteId) : next.add(clienteId)
      return next
    })
    setResultadoMover(null)
  }

  function salirTraslado() {
    if (moviendo) return
    setModoMover(false)
    setSeleccionados(new Set())
    setDestino('')
    setErrorMover(null)
  }

  function activarTraslado() {
    if (modoMover) { salirTraslado(); return }
    setModoMover(true)
    setSeleccionados(new Set())
    setDestino('')
    setErrorMover(null)
    setResultadoMover(null)
    setExpandidos(new Set(grupos.filter(([,g])=>g.clientes.length>0).map(([id])=>id)))
    setLimites({})
  }

  function elegirDestino(valor) {
    if (moviendo) return
    const nuevoId = valor === 'MAESTRO' ? usuarioAuth?.uid : valor
    setDestino(valor)
    setErrorMover(null)
    if (nuevoId) {
      setSeleccionados(prev=>new Set([...prev].filter(id=>!clientes.some(c=>c.id===id&&c.comisionistaId===nuevoId))))
      if (filtroCartera===nuevoId) setFiltroCartera('')
      setExpandidos(new Set(clientes.filter(c=>c.comisionistaId!==nuevoId).map(c=>c.comisionistaId)))
      setLimites({})
    }
  }

  const destinoNombre = destino === 'MAESTRO' ? 'Mi cartera (Maestro)' : comisionistas.find(c=>c.id===destinoId)?.nombre
  const clientesATrasladar = clientes.filter(c=>seleccionados.has(c.id)&&c.comisionistaId!==destinoId)
  const yaEnDestino = !!destinoId && seleccionados.size > clientesATrasladar.length

  async function handleMover() {
    if (!modoMover || moviendo || !destinoId || !destinoNombre || !clientesATrasladar.length) return
    const total = clientesATrasladar.length
    if (!window.confirm(`¿Trasladar ${total} cliente(s) a ${destinoNombre}?`)) return
    setMoviendo(true)
    setErrorMover(null)
    setResultadoMover(null)
    let movidos=0
    try {
      for (const cliente of clientesATrasladar) {
        await reasignarCliente(cliente.id, destinoId)
        movidos++
        setSeleccionados(prev=>{const next=new Set(prev);next.delete(cliente.id);return next})
      }
      setResultadoMover(`${movidos} cliente(s) trasladado(s) a ${destinoNombre}.`)
      setSeleccionados(new Set())
      setDestino('')
      setModoMover(false)
      await cargar()
    } catch (err) {
      console.error('[TabCobranza] Error al trasladar:', err)
      setErrorMover(`Se trasladaron ${movidos} de ${total} clientes. Revisa los pendientes e inténtalo de nuevo.`)
      if (movidos) await cargar()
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
      <div className="mb-3 grid grid-cols-3 divide-x divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-sm" aria-label="Resumen de todos los clientes">
        {[['Clientes',clientes.length,'bg-brand text-white'],['Comisionistas',comisionistas.length,'bg-[#e7eff7] text-[#244c70]'],['Mi cartera',clientes.filter(c=>c.comisionistaId===usuarioAuth?.uid).length,'bg-gold-soft text-[#74541c]']].map(([label,n,color])=><div key={label} className={'min-w-0 px-1 py-2 text-center sm:px-3 sm:py-3 '+color}><p className="money text-xl font-extrabold leading-tight">{n}</p><p className="mt-0.5 text-xs font-medium leading-tight">{label}</p></div>)}
      </div>
      <div className="mb-3 space-y-2.5 rounded-xl border border-line bg-surface p-3 shadow-sm">
        <div className="flex min-h-10 items-center gap-2 rounded-lg border border-line bg-paper px-3 focus-within:border-brand">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className="h-5 w-5 shrink-0 text-ink-soft"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4 4"/></svg>
          <input type="search" aria-label="Buscar cliente" value={busqueda} onChange={e=>{setBusqueda(e.target.value);setLimites({})}} placeholder="Nombre, DNI o celular" className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink outline-none"/>
        </div>
        <label className="flex items-center gap-3 text-xs font-medium text-ink-soft"><span className="shrink-0">Cartera</span><select value={filtroCartera} onChange={e=>{setFiltroCartera(e.target.value);setLimites({})}} className="min-w-0 flex-1 rounded-lg border border-line bg-paper px-2.5 py-2 text-sm text-ink"><option value="">{excluirDestino?'Todas las otras carteras':'Todas las carteras'}</option>{(!excluirDestino||destinoId!==usuarioAuth?.uid)&&<option value={usuarioAuth?.uid||''}>Mi cartera (Maestro)</option>}{comisionistas.filter(c=>!excluirDestino||c.id!==destinoId).map(c=><option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2.5"><p role="status" className="min-w-0 flex-1 text-xs font-medium text-ink-soft">{clientesFiltrados.length} {clientesFiltrados.length===1?'cliente':'clientes'}</p><button type="button" onClick={activarTraslado} disabled={moviendo} aria-pressed={modoMover} aria-controls="panel-traslado-clientes" className={'min-h-9 rounded-lg border px-2.5 py-2 text-xs font-bold '+(modoMover?'border-brand bg-brand text-white':'border-brand/20 bg-brand-soft text-brand')}>{modoMover?'Salir del traslado':'Trasladar clientes'}</button>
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

      {modoMover && (
        <section id="panel-traslado-clientes" className="mb-3 space-y-2 rounded-xl border border-brand/30 bg-brand-soft p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-brand">Trasladar clientes</h3>
            <span role="status" className="rounded-lg bg-surface px-2 py-1 text-xs font-bold text-brand">{seleccionados.size} seleccionados</span>
          </div>
          <p className="text-xs text-ink-soft">{destinoId?'Marca los clientes de las otras carteras.':'Elige el destino y marca los clientes.'}</p>
          <label className="block text-xs font-bold text-ink-soft">Trasladar a
            <select value={destino} onChange={e=>elegirDestino(e.target.value)} disabled={moviendo} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink">
              <option value="">Elegir cartera de destino</option>
              <option value="MAESTRO">Mi cartera (Maestro)</option>
              {comisionistas.filter(c=>c.activo!==false).map(c=><option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </label>
          {yaEnDestino&&<p className="text-xs text-ink-soft">Los clientes que ya están en el destino no se trasladarán.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleMover} disabled={moviendo||!destinoId||!clientesATrasladar.length} className="flex-1 rounded-lg bg-brand px-3 py-2.5 text-sm font-bold text-white disabled:opacity-50">{moviendo?'Trasladando…':`Trasladar ${destinoId?clientesATrasladar.length:seleccionados.size} cliente(s)`}</button>
            <button type="button" onClick={salirTraslado} disabled={moviendo} className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold text-ink-soft">Cancelar</button>
          </div>
        </section>
      )}

      {errorMover && <p className="mb-3 text-sm text-danger">{errorMover}</p>}
      {resultadoMover && <p className="mb-3 text-sm text-success">{resultadoMover}</p>}

      {grupos.length === 0 && (
        <div className="rounded-2xl border border-dashed border-line p-8 text-center text-ink-soft">
          {modoMover?'No hay clientes disponibles para trasladar con estos filtros.':busqueda?'Ningún cliente coincide con la búsqueda.':'Todavía no hay comisionistas registrados.'}
        </div>
      )}

      <div className="space-y-3">
        {grupos.map(([id,g])=>{
          const abierto=!!busqueda.trim()||!!filtroCartera||expandidos.has(id)
          const limite=limites[id]||5
          return <section key={id} className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
            <div className={'flex items-center gap-3 px-3 py-2.5 '+(abierto?'border-b border-line bg-brand-soft':'bg-surface')}>
              <AvatarBusqueda cliente={g} onVer={setFoto}/>
              <button type="button" aria-expanded={abierto} onClick={()=>toggleExpandido(id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <span className="min-w-0 flex-1"><span className="block break-words text-sm font-bold leading-snug text-brand">{g.nombre||'Sin nombre'}</span><span className="mt-0.5 block text-xs text-ink-soft">{id===usuarioAuth?.uid?'Cartera propia':'Comisionista'} · {g.clientes.length} {g.clientes.length===1?'cliente':'clientes'}</span></span>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-brand/20 bg-surface text-brand" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={'h-4 w-4 '+(abierto?'rotate-180':'')}><path d="m6 9 6 6 6-6"/></svg></span>
              </button>
            </div>
            {abierto&&<div className="divide-y divide-line">
              {!g.clientes.length&&<p className="p-3 text-sm text-ink-soft">Sin clientes registrados.</p>}
              {g.clientes.slice(0,limite).map(cl=><article key={cl.id} className={modoMover?'flex items-center gap-3 p-3':'flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between'}>
                {modoMover?<><AvatarBusqueda cliente={cl} onVer={setFoto}/><label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-1"><span className="min-w-0 flex-1"><span className="block break-words text-sm font-bold text-ink">{cl.nombre||'Sin nombre'}</span><EtiquetaEstadoCliente estado={cl.estado}/></span><input type="checkbox" checked={seleccionados.has(cl.id)} onChange={()=>toggleSeleccionado(cl.id)} disabled={moviendo} aria-label={'Seleccionar a '+cl.nombre} className="h-6 w-6 shrink-0 accent-brand"/></label></>:<>
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <AvatarBusqueda cliente={cl} onVer={setFoto}/>
                  <Link to={'/clientes/'+cl.id} className="min-w-0 flex-1"><p className="break-words text-sm font-bold leading-snug text-ink">{cl.nombre||'Sin nombre'}</p><div className="mt-1"><EtiquetaEstadoCliente estado={cl.estado}/></div></Link>
                </div>
                <div className="flex w-full items-stretch gap-2 sm:w-auto sm:shrink-0">
                  <Link to={'/clientes/'+cl.id+'?seccion=prestamos'} className="flex min-h-9 flex-1 items-center justify-center whitespace-nowrap rounded-lg border border-brand/20 bg-surface px-2 py-2 text-center text-xs font-bold text-brand sm:flex-none sm:px-3">Préstamos</Link>
                  <Link to={'/clientes/'+cl.id} className="flex min-h-9 flex-1 items-center justify-center whitespace-nowrap rounded-lg bg-brand px-2 py-2 text-center text-xs font-bold text-white sm:flex-none sm:px-3">Ver ficha <span aria-hidden="true" className="ml-1">›</span></Link>
                  {construirLinkWhatsapp(cl.telefono)&&<a href={construirLinkWhatsapp(cl.telefono)} target="_blank" rel="noopener noreferrer" aria-label={'WhatsApp de '+cl.nombre} className="flex w-10 shrink-0 items-center justify-center rounded-lg border border-success/20 bg-success-soft text-success"><WhatsappIcon className="h-5 w-5"/></a>}
                </div></>}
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
