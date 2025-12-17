import { describe, expect, it } from 'vitest'
import { solveSecretSanta, type Participant, type SecretSantaAssignment } from './solver'

function validateAssignments(participants: Participant[], assignments: SecretSantaAssignment[]) {
  expect(assignments).toHaveLength(participants.length)

  const byGiver = new Map(assignments.map((a) => [a.giverUserId, a.receiverUserId]))
  const receiverSet = new Set(assignments.map((a) => a.receiverUserId))

  expect(byGiver.size).toBe(participants.length)
  expect(receiverSet.size).toBe(participants.length)

  const participantsById = new Map(participants.map((p) => [p.userId, p]))
  for (const p of participants) {
    const receiverUserId = byGiver.get(p.userId)
    expect(receiverUserId).toBeTruthy()
    expect(receiverUserId).not.toBe(p.userId)
    expect(participantsById.has(receiverUserId!)).toBe(true)
  }
}

describe('solveSecretSanta', () => {
  it('solves 3 players', () => {
    const participants: Participant[] = [
      { userId: 'a', name: 'A' },
      { userId: 'b', name: 'B' },
      { userId: 'c', name: 'C' },
    ]

    const result = solveSecretSanta(participants, { seed: 'room-1' })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected ok')

    validateAssignments(participants, result.assignments)
  })

  it('solves 10 players', () => {
    const participants: Participant[] = Array.from({ length: 10 }, (_, i) => {
      const id = `u${i + 1}`
      return { userId: id, name: id.toUpperCase() }
    })

    const result = solveSecretSanta(participants, { seed: 'room-2' })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected ok')

    validateAssignments(participants, result.assignments)
  })

  it('is deterministic given a seed', () => {
    const participants: Participant[] = [
      { userId: 'a', name: 'A' },
      { userId: 'b', name: 'B' },
      { userId: 'c', name: 'C' },
      { userId: 'd', name: 'D' },
      { userId: 'e', name: 'E' },
    ]

    const r1 = solveSecretSanta(participants, { seed: 'room-3' })
    const r2 = solveSecretSanta(participants, { seed: 'room-3' })
    expect(r1).toEqual(r2)
  })
})

