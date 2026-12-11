import { AuthProvider, useAuth } from '@/context/AuthContext'
import { DataProvider } from '@/context/DataContext'
import { UiProvider } from '@/context/UiContext'
import { InstallPrompt } from '@/components/InstallPrompt'
import { Shell } from '@/components/Shell'
import { MemberShell } from '@/components/MemberShell'
import { Login } from '@/pages/Login'

export default function App() {
  return (
    <AuthProvider>
      <Gate />
      <InstallPrompt />
    </AuthProvider>
  )
}

function Gate() {
  const { ready, email, access } = useAuth()
  if (!ready) return <div className="login-screen" />
  if (!email || !access) return <Login />
  if (!access.core && !access.pastor && !access.tarefasViewer) return <MemberShell />
  const readOnly = !access.core
  return (
    <UiProvider readOnly={readOnly}>
      <DataProvider readOnly={readOnly}>
        <Shell />
      </DataProvider>
    </UiProvider>
  )
}
