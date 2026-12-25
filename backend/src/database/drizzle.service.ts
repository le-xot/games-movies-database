import * as schema from '@gmdb/database/schema'
import { SQL } from 'bun'
import { drizzle, type BunSQLDatabase } from 'drizzle-orm/bun-sql'
import { Logger } from '@backend/utils/logger'

const PING_WARNING_INTERVAL_MS = 10_000

export class DrizzleService {
  private readonly logger = new Logger(DrizzleService.name)
  private lastPingWarning = 0
  readonly client: SQL
  readonly db: BunSQLDatabase<typeof schema>

  constructor(connectionString: string) {
    this.client = new SQL(connectionString)
    this.db = drizzle(this.client, { schema })
  }

  async onModuleInit() {
    this.logger.log('🔌 Connecting to database')
    await this.client`select 1`
    this.logger.log('✅ Connected to database')
  }

  /** Быстрая проверка живости соединения с БД для readiness-пробы. */
  async ping(timeoutMs = 2000): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined

    try {
      const query = this.client`select 1`
      query.catch(() => {})
      await Promise.race([
        query,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Database ping timeout')), timeoutMs)
        }),
      ])
      return true
    } catch (error) {
      const now = Date.now()
      if (now - this.lastPingWarning >= PING_WARNING_INTERVAL_MS) {
        this.lastPingWarning = now
        this.logger.warn(
          `Database ping failed: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
      return false
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  async onModuleDestroy() {
    this.logger.log('Closing database pool')
    await this.client.close()
  }
}
