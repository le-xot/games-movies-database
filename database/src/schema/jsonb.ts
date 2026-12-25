import { customType } from 'drizzle-orm/pg-core'

/**
 * `jsonb` для `drizzle-orm/bun-sql` + `Bun.SQL`.
 *
 * Штатный `jsonb()` из `drizzle-orm/pg-core` делает `JSON.stringify(value)` в
 * `mapToDriverValue` (под `node-postgres`), после чего `Bun.SQL` сериализует
 * строку в JSON второй раз и записывает в Postgres JSONB-строку вместо
 * объекта/массива (`jsonb_typeof(...) = 'string'`), ломая `jsonb_array_length`
 * и JSONB-операторы. Передаём значение драйверу напрямую, сохраняя SQL-тип `jsonb`.
 */
export function bunJsonb<TData>() {
  return customType<{ data: TData; driverData: unknown }>({
    dataType: () => 'jsonb',
    toDriver: (value) => value,
    fromDriver: (value) => {
      if (typeof value === 'string') {
        try {
          return JSON.parse(value) as TData
        } catch {
          return value as TData
        }
      }
      return value as TData
    },
  })
}
