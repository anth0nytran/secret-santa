export type RoomStatus = 'lobby' | 'scheduled' | 'countdown' | 'assigned'

export type RoomRow = {
  id: string
  code: string
  status: RoomStatus
  host_user_id: string
  scheduled_start_at: string | null
  countdown_ends_at: string | null
  assignments_locked: boolean
  created_at: string
}

export type RoomMemberRow = {
  id: string
  room_id: string
  user_id: string
  display_name: string
  joined_at: string
}

export type AssignmentRow = {
  room_id: string
  giver_user_id: string
  receiver_user_id: string
  receiver_name: string
}
