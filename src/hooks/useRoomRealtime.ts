import { useEffect } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { getSupabaseClient } from '../lib/supabaseClient'
import type { AssignmentRow, RoomMemberRow, RoomRow } from '../lib/types'

export function useRoomRealtime(args: {
  roomId: string | null
  userId: string
  setRoom: Dispatch<SetStateAction<RoomRow | null>>
  setMembers: Dispatch<SetStateAction<RoomMemberRow[]>>
  setAssignment: Dispatch<SetStateAction<AssignmentRow | null>>
}) {
  const { roomId, userId, setRoom, setMembers, setAssignment } = args

  useEffect(() => {
    if (!roomId) return
    const supabase = getSupabaseClient()

    const channel = supabase.channel(`room:${roomId}`)

    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` },
      (payload) => {
        if (payload.eventType === 'DELETE') return
        setRoom(payload.new as RoomRow)
      },
    )

    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'room_members', filter: `room_id=eq.${roomId}` },
      (payload) => {
        setMembers((current) => {
          const next = [...current]
          if (payload.eventType === 'INSERT') {
            next.push(payload.new as RoomMemberRow)
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as RoomMemberRow
            const idx = next.findIndex((m) => m.id === updated.id)
            if (idx !== -1) next[idx] = updated
          } else if (payload.eventType === 'DELETE') {
            const removed = payload.old as Partial<RoomMemberRow>
            return next.filter((m) => m.id !== removed.id)
          }
          next.sort((a, b) => a.joined_at.localeCompare(b.joined_at))
          return next
        })
      },
    )

    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'assignments', filter: `giver_user_id=eq.${userId}` },
      (payload) => {
        if (payload.eventType === 'DELETE') {
          const removed = payload.old as Partial<AssignmentRow>
          if (removed.room_id === roomId) setAssignment(null)
          return
        }
        const next = payload.new as AssignmentRow
        if (next.room_id === roomId) setAssignment(next)
      },
    )

    void channel.subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [roomId, userId, setRoom, setMembers, setAssignment])
}
