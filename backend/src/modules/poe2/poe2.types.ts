import type { Poe2EventType } from '@gmdb/contract'

export interface Poe2ProfileRecord {
  id: string
  leagueName: string
  releaseAt: string
  characterName: string
  characterClass: string
  ascendancy: string
  buildName: string
  buildUrl: string | null
  poeNinjaUrl: string | null
  note: string | null
  currentLevel: number
  currentZone: string | null
  currentZoneId: string | null
  currentAreaLevel: number | null
  lastEventAt: string | null
  updatedAt: string
}

export interface Poe2EventRecord {
  id: number
  type: Poe2EventType
  occurredAt: string
  characterName: string | null
  characterClass: string | null
  level: number | null
  zoneName: string | null
  zoneId: string | null
  areaLevel: number | null
  act: number | null
  fingerprint: string
  createdAt: string
}

export interface Poe2IngestEventInput {
  type: Poe2EventType
  occurredAt: string
  characterName?: string | null | undefined
  characterClass?: string | null | undefined
  level?: number | null | undefined
  zoneName?: string | null | undefined
  zoneId?: string | null | undefined
  areaLevel?: number | null | undefined
  act?: number | null | undefined
  fingerprint: string
}

export interface Poe2ProfilePatchInput {
  leagueName?: string | undefined
  releaseAt?: string | undefined
  characterName?: string | undefined
  characterClass?: string | undefined
  ascendancy?: string | undefined
  buildName?: string | undefined
  buildUrl?: string | null | undefined
  poeNinjaUrl?: string | null | undefined
  note?: string | null | undefined
}

export interface Poe2ProfileView {
  leagueName: string
  releaseAt: string
  characterName: string
  characterClass: string
  ascendancy: string
  buildName: string
  buildUrl: string | null
  poeNinjaUrl: string | null
  note: string | null
  currentLevel: number
  currentZone: string | null
  currentZoneId: string | null
  currentAreaLevel: number | null
  lastEventAt: string | null
  isLive: boolean
}

export interface Poe2ActSplit {
  act: number
  reachedAt: string
  elapsedSeconds: number
  level: number | null
  zoneId: string | null
  zoneName: string
}

export interface Poe2EndgameSplit {
  reachedAt: string
  elapsedSeconds: number
  level: number | null
  zoneId: string | null
  zoneName: string
  areaLevel: number | null
}

export interface Poe2LevelPoint {
  level: number
  occurredAt: string
  zoneId: string | null
  zoneName: string | null
}

export interface Poe2DeathEntry {
  id: number
  occurredAt: string
  level: number | null
  zoneId: string | null
  zoneName: string | null
  areaLevel: number | null
  characterName: string | null
}

export interface Poe2RecentEvent {
  id: number
  type: Poe2EventType
  occurredAt: string
  characterName: string | null
  level: number | null
  zoneId: string | null
  zoneName: string | null
  areaLevel: number | null
  act: number | null
}

export interface Poe2DeadliestZone {
  zoneId: string | null
  zoneName: string
  count: number
}

export interface Poe2Stats {
  deathCount: number
  zonesVisited: number
  mapsVisited: number
  highestLevel: number
  highestAreaLevel: number | null
  firstEventAt: string | null
  deadliestZone: Poe2DeadliestZone | null
}

export interface Poe2Overview {
  profile: Poe2ProfileView
  stats: Poe2Stats
  actSplits: Poe2ActSplit[]
  endgameSplit: Poe2EndgameSplit | null
  levelHistory: Poe2LevelPoint[]
  deaths: Poe2DeathEntry[]
  recentEvents: Poe2RecentEvent[]
}

export interface Poe2IngestResult {
  received: number
  inserted: number
}
