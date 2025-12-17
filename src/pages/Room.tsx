import type { Session } from '@supabase/supabase-js'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { createEphemeralSupabaseClient, getSupabaseClient } from '../lib/supabaseClient'
import type { AssignmentRow, RoomMemberRow, RoomRow } from '../lib/types'
import { useRoomRealtime } from '../hooks/useRoomRealtime'

function isValidRoomCode(code: string) {
  return /^[A-Z0-9]{6}$/.test(code)
}

function parseJoinError(err: { message: string; code?: string } | null): string {
  if (!err) return 'Unknown error'
  if (err.code === '23505') return 'That name is already taken in this room.'
  if (err.message.includes('ROOM_NOT_FOUND')) return 'Room not found.'
  if (err.message.includes('ROOM_NOT_LOBBY')) return 'Room already started.'
  if (err.message.includes('DISPLAY_NAME_REQUIRED')) return 'Enter a display name.'
  return err.message
}

function formatSeconds(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s}s`
}

function formatDuration(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds))
  const days = Math.floor(s / 86400)
  const hours = Math.floor((s % 86400) / 3600)
  const minutes = Math.floor((s % 3600) / 60)
  const seconds = s % 60

  if (days > 0) return `${days}d ${hours}h ${minutes}m`
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${seconds}s`
  return `${seconds}s`
}

function toDateTimeLocalValue(isoString: string) {
  const d = new Date(isoString)
  const pad = (n: number) => String(n).padStart(2, '0')
  const yyyy = d.getFullYear()
  const mm = pad(d.getMonth() + 1)
  const dd = pad(d.getDate())
  const hh = pad(d.getHours())
  const min = pad(d.getMinutes())
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`
}

function randomToken(length = 6) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  let out = ''
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length]
  return out
}

export default function Room({ session }: { session: Session }) {
  const params = useParams()
  const code = (params.code ?? '').trim().toUpperCase()
  const userId = session.user.id
  const supabase = getSupabaseClient()

  const [room, setRoom] = useState<RoomRow | null>(null)
  const [members, setMembers] = useState<RoomMemberRow[]>([])
  const [assignment, setAssignment] = useState<AssignmentRow | null>(null)
  const [needsJoin, setNeedsJoin] = useState(false)

  const [joinName, setJoinName] = useState('')
  const [scheduledLocal, setScheduledLocal] = useState('')

  const [nowMs, setNowMs] = useState(() => Date.now())
  const [busy, setBusy] = useState<null | 'join' | 'update_profile' | 'start' | 'reset'>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [scheduleSupported, setScheduleSupported] = useState(true)

  const testToolsEnabled = import.meta.env.DEV || import.meta.env.VITE_ENABLE_TEST_TOOLS === 'true'
  const [testBotCount, setTestBotCount] = useState(6)
  const [testToolsBusy, setTestToolsBusy] = useState<null | 'add' | 'clear'>(null)

  const isHost = room?.host_user_id === userId
  // In this flow, member profile edits are disabled once the room is scheduled.

  const testBotMembers = useMemo(
    () => members.filter((m) => m.display_name.startsWith('TESTBOT-')),
    [members],
  )

  const scheduledStartAtMs = room?.scheduled_start_at ? Date.parse(room.scheduled_start_at) : null
  const scheduledRemainingSeconds =
    room?.status === 'scheduled' && scheduledStartAtMs
      ? Math.max(0, Math.ceil((scheduledStartAtMs - nowMs) / 1000))
      : null

  // Full-screen countdown overlay while scheduled (locks the browser UI).
  const shouldShowLockScreen =
    room?.status === 'scheduled' && scheduledStartAtMs !== null && Number.isFinite(scheduledStartAtMs)
  const lockSeconds = shouldShowLockScreen
    ? Math.max(0, Math.ceil((scheduledStartAtMs! - nowMs) / 1000))
    : null

  async function loadRoomAsMember() {
    setLoading(true)
    setError(null)
    setAssignment(null)
    setMembers([])
    setRoom(null)
    setNeedsJoin(false)

    const selectWithSchedule =
      'id, code, status, host_user_id, scheduled_start_at, countdown_ends_at, assignments_locked, created_at'
    const selectWithoutSchedule =
      'id, code, status, host_user_id, countdown_ends_at, assignments_locked, created_at'

    let supportsSchedule = true
    let roomRes = await supabase.from('rooms').select(selectWithSchedule).eq('code', code).maybeSingle()

    if (roomRes.error && /scheduled_start_at/i.test(roomRes.error.message)) {
      supportsSchedule = false
      roomRes = await supabase
        .from('rooms')
        .select(selectWithoutSchedule)
        .eq('code', code)
        .maybeSingle()
    }

    setScheduleSupported(supportsSchedule)

    if (roomRes.error) {
      setError(roomRes.error.message)
      setLoading(false)
      return
    }

    if (!roomRes.data) {
      setNeedsJoin(true)
      setLoading(false)
      return
    }

    const roomRow = (
      supportsSchedule ? roomRes.data : { ...(roomRes.data as object), scheduled_start_at: null }
    ) as RoomRow
    setRoom(roomRow)

    const [membersRes, assignmentRes] = await Promise.all([
      supabase
        .from('room_members')
        .select('id, room_id, user_id, display_name, joined_at')
        .eq('room_id', roomRow.id)
        .order('joined_at', { ascending: true }),
      supabase
        .from('assignments')
        .select('room_id, giver_user_id, receiver_user_id, receiver_name')
        .eq('room_id', roomRow.id)
        .eq('giver_user_id', userId)
        .maybeSingle(),
    ])

    if (membersRes.error) setError(membersRes.error.message)
    setMembers((membersRes.data ?? []) as RoomMemberRow[])

    if (assignmentRes.error) setError(assignmentRes.error.message)
    setAssignment((assignmentRes.data ?? null) as AssignmentRow | null)

    setLoading(false)
  }

  useEffect(() => {
    if (!isValidRoomCode(code)) {
      setError('Invalid room code.')
      setLoading(false)
      return
    }
    void loadRoomAsMember()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, userId])

  // Display name is locked once the room is scheduled (and no edits are supported in this flow).

  useEffect(() => {
    if (!isHost) return
    if (!room?.scheduled_start_at) {
      setScheduledLocal('')
      return
    }
    setScheduledLocal(toDateTimeLocalValue(room.scheduled_start_at))
  }, [isHost, room?.scheduled_start_at])

  useEffect(() => {
    const shouldTick =
      room?.status === 'scheduled' && Boolean(room?.scheduled_start_at)
    if (!shouldTick) return
    const id = window.setInterval(() => setNowMs(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [room?.scheduled_start_at, room?.status])

  useRoomRealtime({
    roomId: room?.id ?? null,
    userId,
    setRoom,
    setMembers,
    setAssignment,
  })

  async function handleJoin() {
    const name = joinName.trim()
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
    setBusy(null)
    await loadRoomAsMember()
  }

  async function handleResetRoom() {
    if (!room) return
    if (!isHost) return

    setBusy('reset')
    setError(null)

    await supabase.from('assignments').delete().eq('room_id', room.id)

    const updates: Record<string, unknown> = {
      status: 'lobby',
      countdown_ends_at: null,
      scheduled_start_at: null,
      assignments_locked: false,
    }
    const res = await supabase
      .from('rooms')
      .update(updates)
      .eq('id', room.id)

    if (res.error) setError(res.error.message)
    setBusy(null)
  }

  // Countdown + assignment generation is server-side now (scheduled Edge Function).

  async function handleSaveSchedule() {
    if (!room) return
    if (!isHost) return
    if (!scheduleSupported) {
      setError('Scheduling is not enabled in your database yet. Re-run `supabase/schema.sql`.')
      return
    }

    if (!scheduledLocal) {
      setError('Pick a date/time to schedule.')
      return
    }

    const scheduledIso = new Date(scheduledLocal).toISOString()
    if (Number.isNaN(Date.parse(scheduledIso))) {
      setError('Invalid date/time.')
      return
    }

    setBusy('start')
    setError(null)

    await supabase.from('assignments').delete().eq('room_id', room.id)

    const res = await supabase
      .from('rooms')
      .update({
        status: 'scheduled',
        scheduled_start_at: scheduledIso,
        countdown_ends_at: null,
        assignments_locked: false,
      })
      .eq('id', room.id)

    if (res.error) setError(res.error.message)
    setBusy(null)
  }

  async function handleClearSchedule() {
    if (!room) return
    if (!isHost) return
    if (!scheduleSupported) {
      setError('Scheduling is not enabled in your database yet. Re-run `supabase/schema.sql`.')
      return
    }
    setBusy('start')
    setError(null)
    const res = await supabase
      .from('rooms')
      .update({ status: 'lobby', scheduled_start_at: null })
      .eq('id', room.id)
    if (res.error) setError(res.error.message)
    setBusy(null)
  }

  async function addTestBots() {
    if (!room) return
    if (!isHost) return
    if (room.status !== 'lobby') {
      setError('Test bots can only join while the room is in lobby.')
      return
    }

    const count = Math.max(1, Math.min(25, Math.floor(testBotCount)))

    setTestToolsBusy('add')
    setError(null)

    try {
      for (let i = 0; i < count; i++) {
        const bot = createEphemeralSupabaseClient()
        const signIn = await bot.auth.signInAnonymously()
        if (signIn.error || !signIn.data.session) {
          throw new Error(signIn.error?.message ?? 'Anonymous sign-in failed for test bot.')
        }

        let displayName = `TESTBOT-${randomToken(4)}-${i + 1}`
        for (let attempt = 0; attempt < 5; attempt++) {
          const join = await bot.rpc('join_room', { room_code: room.code, display_name: displayName })
          if (!join.error) break
          if (join.error.code === '23505') {
            displayName = `TESTBOT-${randomToken(4)}-${i + 1}`
            continue
          }
          throw new Error(join.error.message)
        }
      }

      const membersRes = await supabase
        .from('room_members')
        .select('id, room_id, user_id, display_name, joined_at')
        .eq('room_id', room.id)
        .order('joined_at', { ascending: true })
      if (!membersRes.error) setMembers((membersRes.data ?? []) as RoomMemberRow[])
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      setError(message)
    } finally {
      setTestToolsBusy(null)
    }
  }

  async function clearTestBots() {
    if (!room) return
    if (!isHost) return
    setTestToolsBusy('clear')
    setError(null)

    const res = await supabase
      .from('room_members')
      .delete()
      .eq('room_id', room.id)
      .ilike('display_name', 'TESTBOT-%')

    if (res.error) setError(res.error.message)

    const membersRes = await supabase
      .from('room_members')
      .select('id, room_id, user_id, display_name, joined_at')
      .eq('room_id', room.id)
      .order('joined_at', { ascending: true })
    if (!membersRes.error) setMembers((membersRes.data ?? []) as RoomMemberRow[])

    setTestToolsBusy(null)
  }

  if (!isValidRoomCode(code)) {
    return (
      <div className="glass-panel rounded-3xl p-8 text-center">
        <div className="text-xl font-bold text-neon-red mb-2">Invalid Code</div>
        <p className="text-sm text-slate-400 mb-6">Room codes must be in format AB12CD.</p>
        <Link className="btn-secondary px-6 py-2 rounded-xl text-sm font-bold uppercase tracking-widest inline-block" to="/">
          Return Home
        </Link>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="glass-panel rounded-3xl p-8 flex items-center justify-center gap-4">
        <div className="w-6 h-6 border-2 border-neon-green/30 border-t-neon-green rounded-full animate-spin" />
        <div className="text-sm font-mono text-neon-green animate-pulse">CONNECTING...</div>
      </div>
    )
  }

  if (needsJoin) {
    return (
      <div className="space-y-6">
        {error ? (
          <div className="glass-panel border-neon-red/50 bg-neon-red/10 p-4 text-sm text-rose-200 rounded-2xl flex items-center gap-3">
            <span className="text-xl">⚠️</span>
            {error}
          </div>
        ) : null}

        <div className="glass-panel rounded-3xl p-6 md:p-8">
          <div className="flex items-start justify-between gap-3 mb-6">
            <div>
              <div className="text-sm font-bold text-slate-400 uppercase tracking-wider">Group Code</div>
              <div className="mt-1 font-mono text-4xl font-bold text-neon-green tracking-widest text-shadow-glow">{code}</div>
            </div>
            <Link className="text-xs font-bold text-slate-500 hover:text-white uppercase tracking-widest transition-colors" to="/">
              Exit
            </Link>
          </div>

          <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Your Name</label>
          <input
            className="glass-input w-full rounded-xl px-4 py-3 text-sm"
            placeholder="Enter your name"
            value={joinName}
            onChange={(e) => setJoinName(e.target.value)}
            autoComplete="off"
          />

          <button
            className="btn-primary w-full rounded-xl mt-6 py-3 text-sm font-bold uppercase tracking-widest"
            onClick={handleJoin}
            disabled={busy !== null}
          >
            {busy === 'join' ? 'Joining...' : 'Enter Group'}
          </button>
        </div>
      </div>
    )
  }

  if (!room) {
    return (
      <div className="glass-panel rounded-3xl p-8 text-center">
        <div className="text-xl font-bold text-neon-red mb-2">Room Unavailable</div>
        <p className="text-sm text-slate-400 mb-3">Ask the host for a fresh invite code.</p>
        {error ? (
          <div className="mt-4 rounded-2xl border border-neon-red/30 bg-neon-red/10 p-4 text-left text-xs text-rose-200">
            <div className="font-bold uppercase tracking-wider text-rose-100 mb-1">Details</div>
            <div className="font-mono break-words">{error}</div>
            {error.toLowerCase().includes('scheduled_start_at') ? (
              <div className="mt-2 text-rose-100/80">
                Fix: run the latest <code className="font-mono">supabase/schema.sql</code> (adds
                <code className="font-mono"> rooms.scheduled_start_at</code>).
              </div>
            ) : null}
          </div>
        ) : null}
        <Link className="btn-secondary px-6 py-2 rounded-xl text-sm font-bold uppercase tracking-widest inline-block" to="/">
          Return Home
        </Link>
      </div>
    )
  }

  if (shouldShowLockScreen) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black">
        <div className="text-center">
          <div className="font-mono text-[72px] leading-none md:text-[120px] font-black text-white tabular-nums">
            {lockSeconds !== null ? formatSeconds(lockSeconds) : '—'}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6 pb-20">
      {error ? (
        <div className="glass-panel border-neon-red/50 bg-neon-red/10 p-4 text-sm text-rose-200 rounded-2xl flex items-center gap-3 animate-pulse">
          <span className="text-xl">⚠️</span>
          {error}
        </div>
      ) : null}

      {/* Room Header */}
      <div className="glass-panel rounded-3xl p-6 relative overflow-hidden">
         <div className="absolute top-0 right-0 p-4 opacity-5">
            <svg width="120" height="120" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12,2L1,21H23L12,2M12,6L19.53,19H4.47L12,6Z" />
            </svg>
        </div>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div>
            <div className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">Group Code</div>
            <div className="font-mono text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white to-slate-400 tracking-widest drop-shadow-lg">
              {room.code}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="px-3 py-1 rounded-full border border-neon-green/30 bg-neon-green/10 text-neon-green text-xs font-bold uppercase tracking-wider shadow-[0_0_10px_rgba(0,255,157,0.2)]">
              {room.status}
            </div>
            {room.status === 'scheduled' && room.scheduled_start_at ? (
               <div className="px-3 py-1 rounded-full border border-neon-gold/30 bg-neon-gold/10 text-neon-gold text-xs font-bold uppercase tracking-wider animate-pulse">
                Opens {scheduledRemainingSeconds !== null ? `in ${formatDuration(scheduledRemainingSeconds)}` : 'soon'}
              </div>
            ) : null}
            {isHost ? (
               <div className="px-3 py-1 rounded-full border border-neon-red/30 bg-neon-red/10 text-neon-red text-xs font-bold uppercase tracking-wider">
                HOST
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Lobby Controls */}
      {room.status === 'lobby' ? (
        <div className="glass-panel rounded-3xl p-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-6 h-6 rounded-full bg-slate-800 flex items-center justify-center text-slate-400">
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            </div>
            <div className="text-sm font-bold text-white uppercase tracking-wider">Present Open Time</div>
          </div>

          {room.scheduled_start_at ? (
            <div className="p-4 rounded-xl bg-black/20 border border-white/5 mb-4">
              <p className="text-sm text-slate-300">
                <span className="text-neon-gold">OPENS:</span> {new Date(room.scheduled_start_at).toLocaleString()}
                {scheduledRemainingSeconds !== null
                  ? <span className="block mt-1 font-mono text-xs text-slate-500">Opens in {formatDuration(scheduledRemainingSeconds)}</span>
                  : ''}
              </p>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-black/20 border border-white/5 mb-4">
              <p className="text-sm text-slate-400">No open time set yet.</p>
            </div>
          )}

          {isHost ? (
            scheduleSupported ? (
              <div className="space-y-4 pt-2 border-t border-white/5">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                    Set present open time (local)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="datetime-local"
                      className="glass-input flex-1 rounded-xl px-3 py-2 text-xs"
                      value={scheduledLocal}
                      onChange={(e) => setScheduledLocal(e.target.value)}
                      disabled={busy !== null}
                    />
                    <button
                      className="btn-primary px-4 py-2 rounded-xl text-xs font-bold uppercase"
                      onClick={handleSaveSchedule}
                      disabled={busy !== null}
                    >
                      Save
                    </button>
                    {room.scheduled_start_at ? (
                      <button
                        className="btn-secondary px-4 py-2 rounded-xl text-xs font-bold uppercase text-rose-400 hover:border-rose-400/50"
                        onClick={handleClearSchedule}
                        disabled={busy !== null}
                      >
                        Clear
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-neon-gold/20 bg-neon-gold/10 p-3 text-xs text-slate-200">
                Scheduling needs a DB update. Re-run <code className="font-mono">supabase/schema.sql</code>.
              </div>
            )
          ) : null}
        </div>
      ) : null}

      {/* Players List */}
      <div className="glass-panel rounded-3xl p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-6 h-6 rounded-full bg-slate-800 flex items-center justify-center text-slate-400">
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          </div>
          <div className="text-sm font-bold text-white uppercase tracking-wider">Group Members</div>
          <div className="ml-auto text-xs font-mono text-slate-500">{members.length} JOINED</div>
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {members.map((m) => (
            <div key={m.id} className="group relative flex items-center justify-between p-3 rounded-xl bg-black/20 border border-white/5 hover:border-neon-green/30 transition-all">
               <div className="flex items-center gap-3">
                 <div className={`w-2 h-2 rounded-full ${m.user_id === userId ? 'bg-neon-green shadow-[0_0_8px_rgba(0,255,157,0.8)]' : 'bg-slate-600'}`} />
                 <span className={`text-sm font-medium ${m.user_id === userId ? 'text-white' : 'text-slate-300'}`}>
                   {m.display_name}
                 </span>
               </div>
               <div className="flex gap-2">
                 {m.user_id === room.host_user_id && (
                   <span className="text-[10px] font-bold text-neon-red bg-neon-red/10 px-2 py-1 rounded border border-neon-red/20">HOST</span>
                 )}
                 {m.user_id === userId && (
                   <span className="text-[10px] font-bold text-neon-green bg-neon-green/10 px-2 py-1 rounded border border-neon-green/20">YOU</span>
                 )}
               </div>
            </div>
          ))}
          {members.length === 0 && (
             <div className="col-span-full text-center py-8 text-slate-500 text-sm italic">Waiting for family to join...</div>
          )}
        </div>
      </div>

      {/* Optional (dev): Test bots tools (lobby only) */}
      {room.status === 'lobby' && isHost && testToolsEnabled ? (
        <div className="glass-panel rounded-3xl p-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold uppercase tracking-widest text-slate-400">
                Test Tools
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Adds extra anonymous users into this room for quick testing.
              </div>
            </div>
            <div className="text-xs font-mono text-slate-500">{testBotMembers.length} bots</div>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <input
              className="glass-input w-24 rounded-xl px-3 py-2 text-xs font-mono text-center"
              type="number"
              min={1}
              max={25}
              value={testBotCount}
              onChange={(e) => setTestBotCount(Number(e.target.value))}
              disabled={busy !== null || testToolsBusy !== null}
            />
            <button
              className="btn-secondary px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-widest"
              onClick={() => void addTestBots()}
              disabled={busy !== null || testToolsBusy !== null}
            >
              {testToolsBusy === 'add' ? 'Adding…' : 'Add bots'}
            </button>
            <button
              className="btn-secondary px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-widest text-rose-300 hover:border-rose-400/50"
              onClick={() => void clearTestBots()}
              disabled={busy !== null || testToolsBusy !== null || testBotMembers.length === 0}
            >
              {testToolsBusy === 'clear' ? 'Clearing…' : 'Clear bots'}
            </button>
          </div>
        </div>
      ) : null}

      {/* Assignment View */}
      {room.status === 'assigned' ? (
        <div className="glass-panel rounded-3xl p-1 bg-gradient-to-br from-neon-gold/20 to-neon-red/20">
          <div className="bg-black/80 backdrop-blur-xl rounded-[22px] p-6 md:p-10 text-center">
            <div className="text-sm font-bold text-neon-gold uppercase tracking-[0.3em] mb-6">Your Assignment</div>

            {!assignment ? (
              <div className="py-12">
                 <div className="w-12 h-12 mx-auto border-4 border-slate-700 border-t-slate-300 rounded-full animate-spin mb-4" />
                 <p className="text-sm text-slate-400">Drawing names...</p>
              </div>
            ) : (
              <div className="py-8 animate-in fade-in zoom-in duration-500">
                <p className="text-xs text-slate-400 uppercase tracking-widest mb-4">You are gifting to</p>
                <div className="relative group cursor-default">
                  <div className="absolute -inset-1 rounded-xl bg-gradient-to-r from-neon-red via-neon-gold to-neon-green opacity-50 blur group-hover:opacity-75 transition-opacity duration-500" />
                  <div className="relative rounded-xl bg-black border border-white/10 px-8 py-6">
                    <div className="text-3xl md:text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white to-slate-200 tracking-tight">
                      {assignment.receiver_name}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {isHost ? (
              <button
                className="mt-12 text-xs font-bold text-slate-600 hover:text-rose-400 uppercase tracking-widest transition-colors"
                onClick={handleResetRoom}
                disabled={busy !== null}
              >
                Reset Game
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
