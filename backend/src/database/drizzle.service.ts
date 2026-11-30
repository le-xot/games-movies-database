import { Logger } from '@backend/utils/logger'
import * as schema from '@gmd/database/schema'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'

export class DrizzleService {
  private readonly logger = new Logger(DrizzleService.name)
  readonly pool: Pool
  readonly db: NodePgDatabase<typeof schema>

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString })
    this.pool.on('error', (error) => this.logger.error('Database pool error', error))
    this.db = drizzle(this.pool, { schema })
  }

  async onModuleInit() {
    this.logger.log('🔌 Connecting to database')
    await this.pool.query('select 1')
    this.logger.log('✅ Connected to database')
  }

  /** Быстрая проверка живости соединения с БД для readiness-пробы. */
  async ping(timeoutMs = 2000): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined

    try {
      await Promise.race([
        this.pool.query('select 1'),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Database ping timeout')), timeoutMs)
        }),
      ])
      return true
    } catch {
      return false
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  async onModuleDestroy() {
    this.logger.log('Closing database pool')
    await this.pool.end()
  }
}
