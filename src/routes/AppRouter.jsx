import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { ProtectedRoute } from './ProtectedRoute'
import { ROLES } from '../models/roles'

import PanelCliente from '../features/cliente/PanelCliente'
import LoginPage from '../features/auth/LoginPage'
import PanelMaestro from '../features/maestro/PanelMaestro'
import ConciliacionCaja from '../features/maestro/ConciliacionCaja'
import DetalleComisionista from '../features/maestro/DetalleComisionista'
import DashboardComisionista from '../features/comisionista/DashboardComisionista'
import DetalleCliente from '../features/comisionista/DetalleCliente'
import ChecklistCuotas from '../features/comisionista/ChecklistCuotas'
import ChecklistDelDia from '../features/comisionista/ChecklistDelDia'
import CambiarPin from '../features/comisionista/CambiarPin'

export function AppRouter() {
  return (
    <BrowserRouter>
      <InicioGlobal />
      <Routes>
        <Route path="/login" element={<LoginPage />} />

        {/* Ruta raiz: redirige segun rol */}
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <RedireccionPorRol />
            </ProtectedRoute>
          }
        />

        {/* Rutas del Maestro */}
        <Route
          path="/conciliacion"
          element={
            <ProtectedRoute allowedRoles={[ROLES.MASTER]}>
              <ConciliacionCaja />
            </ProtectedRoute>
          }
        />

        <Route
          path="/comisionistas/:comisionistaId"
          element={
            <ProtectedRoute allowedRoles={[ROLES.MASTER]}>
              <DetalleComisionista />
            </ProtectedRoute>
          }
        />

        {/* Rutas del Comisionista */}
        <Route
          path="/clientes/:clienteId"
          element={
            <ProtectedRoute allowedRoles={[ROLES.COLLECTOR, ROLES.MASTER]}>
              <DetalleCliente />
            </ProtectedRoute>
          }
        />

        <Route
          path="/prestamos/:prestamoId/cuotas"
          element={
            <ProtectedRoute allowedRoles={[ROLES.COLLECTOR, ROLES.MASTER]}>
              <ChecklistCuotas />
            </ProtectedRoute>
          }
        />

        <Route
          path="/checklist-dia"
          element={
            <ProtectedRoute allowedRoles={[ROLES.COLLECTOR]}>
              <ChecklistDelDia />
            </ProtectedRoute>
          }
        />

        <Route path="/cobranza-rapida" element={<ProtectedRoute allowedRoles={[ROLES.MASTER, ROLES.COLLECTOR]}><ChecklistDelDia key="rapida" rapida /></ProtectedRoute>} />

        <Route
          path="/cambiar-pin"
          element={
            <ProtectedRoute allowedRoles={[ROLES.COLLECTOR, ROLES.MASTER]}>
              <CambiarPin />
            </ProtectedRoute>
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

function RedireccionPorRol() {
  const { role } = useAuth()
  if (role === ROLES.CLIENT) return <PanelCliente />
  if (role === ROLES.MASTER) return <PanelMaestro />
  if (role === ROLES.COLLECTOR) return <DashboardComisionista />
  return (
    <div className="flex min-h-screen items-center justify-center text-ink-soft px-6 text-center">
      Tu cuenta no tiene un rol valido asignado. Contacta al administrador.
    </div>
  )
}

function InicioGlobal(){
  const {role}=useAuth()
  const location=useLocation()
  const navigate=useNavigate()
  if(![ROLES.MASTER,ROLES.COLLECTOR].includes(role)||location.pathname==='/login')return null
  return <button type="button" title="Ir al inicio" aria-label="Ir al panel principal" className="inicio-global" onClick={()=>{navigate({pathname:'/',search:'?vista=inicio'},{replace:true});window.scrollTo(0,0)}}>
    <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg><span>Inicio</span>
  </button>
}
