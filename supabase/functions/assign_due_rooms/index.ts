/// <reference lib="deno.ns" />

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

type Participant = {
  userId: string
  name: string
}

type SecretSantaAssignment = {
  giverUserId: string
  receiverUserId: string
  receiverName: string
}

type SolveResult = { ok: true; assignments: SecretSantaAssignment[] } | { ok: false; reason: 'NO_SOLUTION' }

function hash32(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

function orderBySeed(seed: string, giverUserId: string, receiverIds: string[]): string[] {
  return [...receiverIds].sort((a, b) => {
    const ha = hash32(`${seed}:${giverUserId}:${a}`)
    const hb = hash32(`${seed}:${giverUserId}:${b}`)
    return ha - hb
  })
}

function solveSecretSanta(participants: Participant[], opts?: { seed?: string }): SolveResult {
  if (participants.length < 2) return { ok: false, reason: 'NO_SOLUTION' }

  const seed = opts?.seed ?? 'default'
  const uniqueUsers = new Set(participants.map((p) => p.userId))
  if (uniqueUsers.size !== participants.length) return { ok: false, reason: 'NO_SOLUTION' }

  const nameByUserId = new Map(participants.map((p) => [p.userId, p.name] as const))

  const baseCandidatesByGiver = new Map<string, string[]>()
  for (const giver of participants) {
    const base = participants
      .filter((receiver) => receiver.userId !== giver.userId)
      .map((r) => r.userId)
    if (base.length === 0) return { ok: false, reason: 'NO_SOLUTION' }
    baseCandidatesByGiver.set(giver.userId, orderBySeed(seed, giver.userId, base))
  }

  const giverUserIds = [...baseCandidatesByGiver.keys()].sort()
  const usedReceivers = new Set<string>()
  const assignmentByGiver = new Map<string, string>()

  function pickNextGiver(): { giverUserId: string; availableReceivers: string[] } | null {
    let best: { giverUserId: string; availableReceivers: string[] } | null = null

    for (const giverUserId of giverUserIds) {
      if (assignmentByGiver.has(giverUserId)) continue
      const base = baseCandidatesByGiver.get(giverUserId) ?? []
      const available = base.filter((rid) => !usedReceivers.has(rid))
      if (available.length === 0) return null
      if (!best || available.length < best.availableReceivers.length) {
        best = { giverUserId, availableReceivers: available }
        if (available.length === 1) break
      }
    }

    return best
  }

  function backtrack(): boolean {
    if (assignmentByGiver.size === giverUserIds.length) return true

    const next = pickNextGiver()
    if (!next) return false

    for (const receiverUserId of next.availableReceivers) {
      assignmentByGiver.set(next.giverUserId, receiverUserId)
      usedReceivers.add(receiverUserId)

      if (backtrack()) return true

      usedReceivers.delete(receiverUserId)
      assignmentByGiver.delete(next.giverUserId)
    }

    return false
  }

  const ok = backtrack()
  if (!ok) return { ok: false, reason: 'NO_SOLUTION' }

  const assignments: SecretSantaAssignment[] = giverUserIds.map((giverUserId) => {
    const receiverUserId = assignmentByGiver.get(giverUserId)
    if (!receiverUserId) throw new Error('Invariant violated: missing receiver')
    const receiverName = nameByUserId.get(receiverUserId) ?? '(unknown)'
    return { giverUserId, receiverUserId, receiverName }
  })

  return { ok: true, assignments }
}

type RoomRow = {
  id: string
  status: 'lobby' | 'scheduled' | 'countdown' | 'assigned'
  scheduled_start_at: string | null
  countdown_ends_at: string | null
  assignments_locked: boolean
}

function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data, null, 2), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
    ...init,
  })
}

function getEnv(name: string): string {
  const v = Deno.env.get(name)
  if (!v) throw new Error(`Missing env var: ${name}`)
  return v
}

async function assignRoom(args: {
  supabase: ReturnType<typeof createClient>
  room: RoomRow
  nowIso: string
}): Promise<{ ok: true; applied: boolean } | { ok: false; reason: string }> {
  const { supabase, room, nowIso } = args

  // Atomic lock to ensure only one worker assigns.
  let lockQ = supabase
    .from('rooms')
    .update({ assignments_locked: true, status: 'assigned' })
    .eq('id', room.id)
    .eq('assignments_locked', false)

  if (room.status === 'scheduled') {
    lockQ = lockQ.eq('status', 'scheduled').lte('scheduled_start_at', nowIso)
  } else {
    return { ok: false, reason: 'ROOM_NOT_ELIGIBLE' }
  }

  const lock = await lockQ.select('id').maybeSingle()
  if (lock.error) return { ok: false, reason: `LOCK_ERROR: ${lock.error.message}` }
  if (!lock.data) return { ok: true, applied: false } // someone else got it or not due anymore

  const membersRes = await supabase
    .from('room_members')
    .select('user_id, display_name, joined_at')
    .eq('room_id', room.id)
    .order('joined_at', { ascending: true })

  if (membersRes.error) {
    // Unlock so it can retry.
    await supabase
      .from('rooms')
      .update({ assignments_locked: false, status: room.status })
      .eq('id', room.id)
      .eq('assignments_locked', true)
    return { ok: false, reason: `MEMBERS_ERROR: ${membersRes.error.message}` }
  }

  const members = (membersRes.data ?? []) as Array<{
    user_id: string
    display_name: string
  }>

  const participants: Participant[] = members.map((m) => ({
    userId: m.user_id,
    name: m.display_name,
  }))

  const solved = solveSecretSanta(participants, { seed: room.id })
  if (!solved.ok) {
    await supabase.from('assignments').delete().eq('room_id', room.id)
    await supabase
      .from('rooms')
      .update({
        status: 'lobby',
        countdown_ends_at: null,
        scheduled_start_at: null,
        assignments_locked: false,
      })
      .eq('id', room.id)
    return { ok: false, reason: 'NO_SOLUTION' }
  }

  const rows = solved.assignments.map((a) => ({
    room_id: room.id,
    giver_user_id: a.giverUserId,
    receiver_user_id: a.receiverUserId,
    receiver_name: a.receiverName,
  }))

  const write = await supabase.from('assignments').upsert(rows, {
    onConflict: 'room_id,giver_user_id',
  })
  if (write.error) {
    // If assignment write fails, revert room to allow retry.
    await supabase.from('assignments').delete().eq('room_id', room.id)
    await supabase
      .from('rooms')
      .update({
        status: 'lobby',
        countdown_ends_at: null,
        scheduled_start_at: null,
        assignments_locked: false,
      })
      .eq('id', room.id)
    return { ok: false, reason: `WRITE_ERROR: ${write.error.message}` }
  }

  return { ok: true, applied: true }
}

Deno.serve(async (req) => {
  try {
    // Optional: lightweight auth for manual invocation (cron uses unauthenticated internal calls).
    // If you set CRON_SECRET, require header `x-cron-secret`.
    const cronSecret = Deno.env.get('CRON_SECRET')
    if (cronSecret) {
      const got = req.headers.get('x-cron-secret')
      if (got !== cronSecret) return json({ error: 'Unauthorized' }, { status: 401 })
    }

    const supabaseUrl = getEnv('SUPABASE_URL')
    const serviceRoleKey = getEnv('SUPABASE_SERVICE_ROLE_KEY')

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })

    const nowIso = new Date().toISOString()

    // Rooms due from scheduled open time.
    const scheduledRoomsRes = await supabase
      .from('rooms')
      .select('id,status,scheduled_start_at,countdown_ends_at,assignments_locked')
      .eq('assignments_locked', false)
      .eq('status', 'scheduled')
      .not('scheduled_start_at', 'is', null)
      .lte('scheduled_start_at', nowIso)

    if (scheduledRoomsRes.error) {
      return json({ error: `SCHEDULED_QUERY_ERROR: ${scheduledRoomsRes.error.message}` }, { status: 500 })
    }

    const dueRooms = (scheduledRoomsRes.data ?? []) as RoomRow[]

    const summary: {
      nowIso: string
      dueRooms: number
      assigned: number
      skipped: number
      failed: number
      failures: Array<{ roomId: string; reason: string }>
    } = { nowIso, dueRooms: dueRooms.length, assigned: 0, skipped: 0, failed: 0, failures: [] }

    for (const room of dueRooms) {
      const res = await assignRoom({ supabase, room, nowIso })
      if (res.ok) {
        if (res.applied) summary.assigned += 1
        else summary.skipped += 1
      } else if (res.reason === 'ROOM_NOT_ELIGIBLE') {
        summary.skipped += 1
      } else {
        summary.failed += 1
        summary.failures.push({ roomId: room.id, reason: res.reason })
      }
    }

    return json(summary)
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return json({ error: message }, { status: 500 })
  }
})


