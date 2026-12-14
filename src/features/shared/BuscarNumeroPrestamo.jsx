import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { numeracionPrestamos } from '../../services/numeracionPrestamos'
export function BuscarNumeroPrestamo(){
  const [numero,setNumero]=useState('')
  const [aviso,setAviso]=useState('')
  const [ocupado,setOcupado]=useState(false)
  const navigate=useNavigate()
  async function buscar(e){
    e.preventDefault();setAviso('');setOcupado(true)
    try{const r=await numeracionPrestamos('buscar',{numero:Number(numero)});if(r.clienteId)navigate('/clientes/'+r.clienteId);else setAviso('No se encontró ese préstamo en tu cartera.')}catch(e){setAviso(e.message)}finally{setOcupado(false)}
  }
  return <form onSubmit={buscar} className="mb-4 rounded-xl border border-line bg-surface p-3"><label className="block text-xs font-bold text-ink-soft">Buscar préstamo por número</label><div className="mt-2 flex gap-2"><input inputMode="numeric" value={numero} onChange={e=>setNumero(e.target.value.replace(/\D/g,''))} placeholder="Ej. 0001" className="min-w-0 flex-1 rounded-lg border border-line bg-paper px-3 py-2 text-sm"/><button disabled={ocupado||!numero||Number(numero)<1} className="rounded-lg bg-brand px-3 text-xs font-bold text-white disabled:opacity-50">Buscar</button></div>{aviso&&<p role="status" className="mt-2 text-xs text-ink-soft">{aviso}</p>}</form>
}
