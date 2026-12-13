/** Notes a person keeps about people in their life. Private: never uploaded, never gathered automatically. */
export const RELATIONSHIPS = ['Friend', 'Family', 'Colleague', 'Manager', 'Partner', 'Mentor', 'Custom'] as const
export type Observation = { text: string; /** What the person writes is their own view of the other person, never a fact about them. */ kind: 'observed' | 'stated'; at: number }

export interface PersonProfile {
  id: string; schema: number
  name: string
  /** Optional small picture (data URL), kept only in this record on this device. */
  photo?: string
  relationship: string
  personality: string
  qualities: string[]; strengths: string[]; interests: string[]
  /** How they like to be spoken to, in the user's words. */
  communication: string[]
  appreciates: string[]; dislikes: string[]
  boundaries: string[]
  /** Patterns the user has noticed. These are the user's observations, not verified facts. */
  patterns: Observation[]
  notes: string
  dates: { label: string; date: string }[]
  /** Remind the user to check in (days between), shown in the People tab only. */
  checkInDays?: number
  createdAt: number; updatedAt: number
}
export interface PersonNote {
  id: string; personId: string; personName: string
  kind: 'interaction' | 'reflection' | 'preparation'
  text: string
  date: string
  at: number
}
