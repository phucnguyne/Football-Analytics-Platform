export interface CoachCareerEntry {
  name: string
  from?: string
  to?: string
  role?: 'head-coach' | 'assistant-coach'
  teamId?: number
  source?: { name: string; url: string }
}

export interface Team {
  id: string
  name: string
  shortName?: string
  crest?: string
  founded?: number
  venue?: string
  homeStadium?: { name: string; image: string }
  clubColors?: string
  address?: string
  website?: string
  history?: string
  owner?: string
  sponsor?: string
  coach?: {
    id: string
    name: string
    dateOfBirth?: string
    nationality?: string
    photo?: string
    career?: CoachCareerEntry[]
  }
}
