export type Participant = {
  userId: string
  name: string
}

export type SecretSantaAssignment = {
  giverUserId: string
  receiverUserId: string
  receiverName: string
}

export type SolveResult =
  | { ok: true; assignments: SecretSantaAssignment[] }
  | { ok: false; reason: 'NO_SOLUTION' }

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

export function solveSecretSanta(
  participants: Participant[],
  opts?: { seed?: string },
): SolveResult {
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

