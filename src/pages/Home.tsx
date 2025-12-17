import type { Session } from '@supabase/supabase-js'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { generateRoomCode } from '../lib/roomCode'
import { getSupabaseClient } from '../lib/supabaseClient'

function parseJoinError(err: { message: string; code?: string } | null): string {
  if (!err) return 'Unknown error'
  if (err.code === '23505') return 'That name is already taken in this room.'
  if (err.message.includes('ROOM_NOT_FOUND')) return 'Room not found.'
  if (err.message.includes('ROOM_NOT_LOBBY')) return 'Room already started.'
  if (err.message.includes('DISPLAY_NAME_REQUIRED')) return 'Enter a display name.'
  return err.message
}

function isValidRoomCode(code: string) {
  return /^[A-Z0-9]{6}$/.test(code)
}

export default function Home({ session }: { session: Session }) {
  const navigate = useNavigate()
  const userId = session.user.id
  const supabase = getSupabaseClient()

  const [createName, setCreateName] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [joinName, setJoinName] = useState('')
  const [busy, setBusy] = useState<'create' | 'join' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const normalizedJoinCode = useMemo(() => joinCode.trim().toUpperCase(), [joinCode])

  async function handleCreate() {
    const name = createName.trim()
    if (!name) {
      setError('Enter your name to create a room.')
      return
    }

    setBusy('create')
    setError(null)

    let code: string | null = null
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = generateRoomCode(6)
      const insert = await supabase.from('rooms').insert({ code: candidate, host_user_id: userId })
      if (!insert.error) {
        code = candidate
        break
      }
      if (insert.error.code === '23505') continue
      setError(insert.error.message)
      setBusy(null)
      return
    }

    if (!code) {
      setError('Could not generate a unique code. Please try again.')
      setBusy(null)
      return
    }

    const join = await supabase.rpc('join_room', { room_code: code, display_name: name })
    if (join.error) {
      setError(parseJoinError(join.error))
      setBusy(null)
      return
    }

    navigate(`/room/${code}`)
  }

  async function handleJoin() {
    const code = normalizedJoinCode
    const name = joinName.trim()
    if (!isValidRoomCode(code)) {
      setError('Enter a valid 6-character room code (e.g., AB12CD).')
      return
    }
    if (!name) {
      setError('Enter your name to join.')
      return
    }

    setBusy('join')
    setError(null)

    const join = await supabase.rpc('join_room', { room_code: code, display_name: name })
    if (join.error) {
      setError(parseJoinError(join.error))
      setBusy(null)
      return
    }

    navigate(`/room/${code}`)
  }

  return (
    <div className="space-y-6">
      {error ? (
        <div className="glass-panel border-neon-red/50 bg-neon-red/10 p-4 text-sm text-rose-200 rounded-2xl flex items-center gap-3 animate-pulse">
          <span className="text-xl">⚠️</span>
          {error}
        </div>
      ) : null}

      {/* Create Room Panel */}
      <div className="glass-panel rounded-3xl p-6 md:p-8 relative overflow-hidden group">
        <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
          <svg width="100" height="100" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
          </svg>
        </div>
        
        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-8 h-8 rounded-full bg-neon-green/20 flex items-center justify-center text-neon-green">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
            </div>
            <div className="text-lg font-bold text-white tracking-wide uppercase">New Group</div>
          </div>
          <p className="text-sm text-slate-400 ml-11">Start a new Secret Santa group.</p>

          <div className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-bold text-neon-green/80 uppercase tracking-wider mb-2">Your Name</label>
              <input
                className="glass-input w-full rounded-xl px-4 py-3 text-sm"
                placeholder="Enter your name"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                autoComplete="off"
              />
            </div>
            
            <button
              className="btn-primary w-full rounded-xl py-3 text-sm font-bold uppercase tracking-widest"
              onClick={handleCreate}
              disabled={busy !== null}
            >
              {busy === 'create' ? 'Creating...' : 'Create Group'}
            </button>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="h-px bg-slate-800 flex-1" />
        <span className="text-xs font-mono text-slate-600 uppercase tracking-widest">Or Join</span>
        <div className="h-px bg-slate-800 flex-1" />
      </div>

      {/* Join Room Panel */}
      <div className="glass-panel rounded-3xl p-6 md:p-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-8 h-8 rounded-full bg-neon-gold/20 flex items-center justify-center text-neon-gold">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>
          </div>
          <div className="text-lg font-bold text-white tracking-wide uppercase">Join Group</div>
        </div>
        <p className="text-sm text-slate-400 ml-11">Enter the 6-character room code.</p>

        <div className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-bold text-neon-gold/80 uppercase tracking-wider mb-2">Room Code</label>
            <input
              className="glass-input w-full rounded-xl px-4 py-3 font-mono text-lg text-center tracking-[0.5em] uppercase placeholder:tracking-normal placeholder:text-sm"
              placeholder="AB12CD"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              autoComplete="off"
              inputMode="text"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Your Name</label>
            <input
              className="glass-input w-full rounded-xl px-4 py-3 text-sm"
              placeholder="Enter your name"
              value={joinName}
              onChange={(e) => setJoinName(e.target.value)}
              autoComplete="off"
            />
          </div>

          <button
            className="btn-secondary w-full rounded-xl py-3 text-sm font-bold uppercase tracking-widest"
            onClick={handleJoin}
            disabled={busy !== null}
          >
            {busy === 'join' ? 'Joining...' : 'Join Group'}
          </button>
        </div>
      </div>
    </div>
  )
}
