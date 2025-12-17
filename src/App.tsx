import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { useAnonSession } from './hooks/useAnonSession'
import Home from './pages/Home'
import Room from './pages/Room'
import { Background } from './components/Background'

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen relative overflow-hidden">
      <Background />
      <div className="mx-auto flex min-h-screen max-w-lg flex-col px-6 py-12 relative z-10">
        <header className="mb-10 text-center">
          <div className="inline-block relative">
            <div className="absolute -inset-1 rounded-full bg-gradient-to-r from-neon-green to-neon-red opacity-30 blur-lg animate-pulse-slow" />
            <h1 className="relative text-4xl font-black tracking-tighter text-transparent bg-clip-text bg-gradient-to-r from-white via-slate-200 to-slate-400 drop-shadow-sm uppercase italic">
               Family Secret <span className="text-neon-red neon-text">Santa</span>
            </h1>
          </div>
          <div className="mt-2 text-sm font-medium tracking-widest text-neon-green/80 uppercase">
            Christmas {new Date().getFullYear()}
          </div>
        </header>
        <main className="flex-1 w-full">{children}</main>
        <footer className="mt-12 text-center text-[10px] tracking-widest text-slate-600 uppercase">
          <span>Secured by Supabase • End-to-End Encrypted</span>
        </footer>
      </div>
    </div>
  )
}

function LoadingScreen() {
  return (
    <Shell>
      <div className="glass-panel rounded-3xl p-8 text-center flex flex-col items-center justify-center min-h-[300px]">
        <div className="w-12 h-12 border-4 border-neon-red/30 border-t-neon-red rounded-full animate-spin mb-4" />
        <div className="text-sm font-medium text-slate-300 animate-pulse">Loading...</div>
      </div>
    </Shell>
  )
}

function ErrorScreen({ message }: { message: string }) {
  return (
    <Shell>
      <div className="glass-panel rounded-3xl border-neon-red/30 p-6 relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-1 bg-neon-red/50" />
        <div className="flex items-start gap-4">
          <div className="text-2xl">⚠️</div>
          <div>
            <div className="text-lg font-bold text-neon-red mb-1">System Error</div>
            <div className="text-sm text-slate-300 leading-relaxed mb-4">{message}</div>
            <div className="text-xs text-slate-500 font-mono bg-black/40 p-3 rounded-lg border border-white/5">
              Config: <span className="text-neon-green">VITE_SUPABASE_URL</span> missing
            </div>
          </div>
        </div>
      </div>
    </Shell>
  )
}

function AppRoutes({ session }: { session: Session }) {
  return (
    <Routes>
      <Route path="/" element={<Home session={session} />} />
      <Route path="/room/:code" element={<Room session={session} />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  const sessionState = useAnonSession()

  if (sessionState.status === 'loading') return <LoadingScreen />
  if (sessionState.status === 'error') return <ErrorScreen message={sessionState.error} />

  return (
    <BrowserRouter>
      <Shell>
        <AppRoutes session={sessionState.session} />
      </Shell>
    </BrowserRouter>
  )
}
