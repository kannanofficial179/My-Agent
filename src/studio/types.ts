export type AssistantCapability = 'life' | 'people' | 'music' | 'games' | 'web' | 'notes'
export const CAPABILITIES: { id: AssistantCapability; label: string; desc: string }[] = [
  { id: 'life', label: 'Rules & routines', desc: 'Read and change your rules and daily routines' },
  { id: 'people', label: 'People profiles', desc: 'Use the profiles you saved to suggest how to communicate' },
  { id: 'notes', label: 'Notes & tasks', desc: 'Read and add notes and tasks' },
  { id: 'music', label: 'Music', desc: 'Play and manage music' },
  { id: 'games', label: 'Games', desc: 'Start games and brain exercises' },
  { id: 'web', label: 'Web research', desc: 'Look things up online when Web search is on' },
]
export interface CustomAssistant {
  id: string; schema: number
  name: string; avatar: string; accent: string
  description: string
  personality: string
  tone: 'friendly' | 'professional'
  length: 'concise' | 'detailed'
  motivation: 'motivational' | 'neutral'
  style: 'direct' | 'explanatory'
  language: 'english' | 'tamil' | 'thanglish'
  askClarifying: boolean
  useContext: boolean
  expertise: string[]
  instructions: string
  capabilities: AssistantCapability[]
  voice?: string
  template?: string
  active: boolean
  createdAt: number; updatedAt: number
}
