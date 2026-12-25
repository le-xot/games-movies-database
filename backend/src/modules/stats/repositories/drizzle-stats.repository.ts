import { RecordStatus, RecordType } from '@gmdb/contract'
import { recordRatings, records } from '@gmdb/database/schema'
import { sql } from 'drizzle-orm'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type {
  GenreCount,
  GenreGradeCount,
  GenreStatusCount,
  GradeCount,
  RecordsStats,
  StatusCount,
} from '@backend/modules/stats/stats.types'
import type { RecordGenre, RecordGrade } from '@gmdb/contract'

type RecordGroupingRow = {
  genre: RecordGenre | null
  status: RecordStatus | null
  grade: RecordGrade | null
  gid: number
  value: number
}

type FriendsGroupingRow = {
  genre: RecordGenre | null
  grade: RecordGrade | null
  gid: number
  value: number
}

export class DrizzleStatsRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async getRecordsStats(): Promise<RecordsStats> {
    const [recordRows, friendsRows] = await Promise.all([
      this.drizzle.db.execute<RecordGroupingRow>(sql`
        SELECT
          ${records.genre} AS genre,
          ${records.status} AS status,
          ${records.grade} AS grade,
          GROUPING(${records.genre}, ${records.status}, ${records.grade})::int AS gid,
          count(*)::int AS value
        FROM ${records}
        WHERE ${records.type} = ${RecordType.WRITTEN}
          AND (${records.status} IS NULL OR ${records.status} <> ${RecordStatus.NOTINTERESTED})
        GROUP BY GROUPING SETS (
          (),
          (${records.genre}),
          (${records.status}),
          (${records.grade}),
          (${records.genre}, ${records.status}),
          (${records.genre}, ${records.grade})
        )
      `),
      this.drizzle.db.execute<FriendsGroupingRow>(sql`
        SELECT
          ${records.genre} AS genre,
          ${recordRatings.grade} AS grade,
          GROUPING(${records.genre}, ${recordRatings.grade})::int AS gid,
          count(*)::int AS value
        FROM ${recordRatings}
        INNER JOIN ${records} ON ${recordRatings.recordId} = ${records.id}
        WHERE ${records.type} = ${RecordType.WRITTEN}
          AND (${records.status} IS NULL OR ${records.status} <> ${RecordStatus.NOTINTERESTED})
        GROUP BY GROUPING SETS (
          (${recordRatings.grade}),
          (${records.genre}, ${recordRatings.grade})
        )
      `),
    ])

    let total = 0
    const byGenre: GenreCount[] = []
    const byStatus: StatusCount[] = []
    const byGrade: GradeCount[] = []
    const byGenreStatus: GenreStatusCount[] = []
    const byGenreGrade: GenreGradeCount[] = []

    for (const row of recordRows) {
      if (row.gid === 7) {
        total = row.value
      } else if (row.gid === 3 && row.genre) {
        byGenre.push({ genre: row.genre, count: row.value })
      } else if (row.gid === 5 && row.status) {
        byStatus.push({ status: row.status, count: row.value })
      } else if (row.gid === 6 && row.grade) {
        byGrade.push({ grade: row.grade, count: row.value })
      } else if (row.gid === 1 && row.genre && row.status) {
        byGenreStatus.push({ genre: row.genre, status: row.status, count: row.value })
      } else if (row.gid === 2 && row.genre && row.grade) {
        byGenreGrade.push({ genre: row.genre, grade: row.grade, count: row.value })
      }
    }

    const byFriendsGrade: GradeCount[] = []
    const byFriendsGenreGrade: GenreGradeCount[] = []

    for (const row of friendsRows) {
      if (row.gid === 2 && row.grade) {
        byFriendsGrade.push({ grade: row.grade, count: row.value })
      } else if (row.gid === 0 && row.genre && row.grade) {
        byFriendsGenreGrade.push({ genre: row.genre, grade: row.grade, count: row.value })
      }
    }

    byGenre.sort((a, b) => a.genre.localeCompare(b.genre))
    byStatus.sort((a, b) => a.status.localeCompare(b.status))
    byGrade.sort((a, b) => a.grade.localeCompare(b.grade))
    byGenreStatus.sort((a, b) => a.genre.localeCompare(b.genre) || a.status.localeCompare(b.status))
    byGenreGrade.sort((a, b) => a.genre.localeCompare(b.genre) || a.grade.localeCompare(b.grade))
    byFriendsGrade.sort((a, b) => a.grade.localeCompare(b.grade))
    byFriendsGenreGrade.sort(
      (a, b) => a.genre.localeCompare(b.genre) || a.grade.localeCompare(b.grade),
    )

    return {
      total,
      byGenre,
      byStatus,
      byGrade,
      byFriendsGrade,
      byFriendsGenreGrade,
      byGenreStatus,
      byGenreGrade,
    }
  }
}
