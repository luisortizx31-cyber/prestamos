import { PantallaProvider } from './features/shared/PreferenciasPantalla'
import { AuthProvider } from './context/AuthContext'
import { AppRouter } from './routes/AppRouter'

export default function App() {
  return (
    <AuthProvider>
      <PantallaProvider><AppRouter /></PantallaProvider>
    </AuthProvider>
  )
}
