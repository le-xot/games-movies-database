import {
  AccountPlatform as AccountPlatformValues,
  LimitType as LimitTypeValues,
  RecordGenre as RecordGenreValues,
  RecordGrade as RecordGradeValues,
  RecordStatus as RecordStatusValues,
  RecordType as RecordTypeValues,
} from '@gmdb/contract'
import { t } from 'elysia'

/**
 * Схемы перечислений строятся из словарей `@gmdb/contract` штатным `t.Enum`:
 * TypeBox сам собирает union литералов и сохраняет литеральный тип, поэтому
 * типы Eden не деградируют до `string`. Схемы передаются в роуты напрямую.
 */
export const AccountPlatform = t.Enum(AccountPlatformValues)
export const LimitType = t.Enum(LimitTypeValues)

export const RecordGenre = t.Enum(RecordGenreValues)
export const RecordStatus = t.Enum(RecordStatusValues)
export const RecordGrade = t.Enum(RecordGradeValues)
export const RecordType = t.Enum(RecordTypeValues)

/**
 * Ссылка на внешний ресурс: абсолютный http(s) с хостом, в котором есть точка.
 * IP-литералы и `localhost` здесь проходят, но их отбивает allow-list провайдеров.
 */
export const HTTP_URL_PATTERN = '^https?://[^/\\s]+\\.[^/\\s]+'

/** Положительный 32-битный целочисленный ID (границы PostgreSQL `integer`). */
export const PG_INT_ID = t.Number({ minimum: 1, maximum: 2_147_483_647, multipleOf: 1 })

/** Ответ на действие без полезной нагрузки: `{ success: true }`. */
export const SuccessResponseDTO = t.Object({ success: t.Boolean() })
