import { useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient'

type UseAnonSessionState =
  | { status: 'loading'; session: null; error: null }
  | { status: 'ready'; session: Session; error: null }
  | { status: 'error'; session: null; error: string }

export function useAnonSession(): UseAnonSessionState {
  const [state, setState] = useState<UseAnonSessionState>(() => {
    if (!isSupabaseConfigured) {
      return {
        status: 'error',
        session: null,
        error: 'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.',
      }
    }
    return { status: 'loading', session: null, error: null }
  })

  useEffect(() => {
    let cancelled = false
    if (!isSupabaseConfigured) return

    const supabase = getSupabaseClient()

    async function ensureSession() {
      const { data, error } = await supabase.auth.getSession()
      if (cancelled) return
      if (error) {
        setState({ status: 'error', session: null, error: error.message })
        return
      }

      if (data.session) {
        setState({ status: 'ready', session: data.session, error: null })
        return
      }

      const signIn = await supabase.auth.signInAnonymously()
      if (cancelled) return
      if (signIn.error || !signIn.data.session) {
        setState({
          status: 'error',
          session: null,
          error:
            signIn.error?.message ??
            'Anonymous sign-in failed. Ensure it is enabled in Supabase Auth.',
        })
        return
      }

      setState({ status: 'ready', session: signIn.data.session, error: null })
    }

    void ensureSession()

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (cancelled) return
      if (session) setState({ status: 'ready', session, error: null })
    })

    return () => {
      cancelled = true
      authListener.subscription.unsubscribe()
    }
  }, [])

  return useMemo(() => state, [state])
}
