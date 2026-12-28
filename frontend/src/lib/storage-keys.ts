/**
 * Все ключи `localStorage`/`sessionStorage` в одном месте: раньше они были
 * литералами по файлам, а `main.ts` чистил чужие ключи по строкам.
 */
export const STORAGE_KEYS = {
  appVersion: 'app_version',
  loginReturnUrl: 'loginReturnUrl',
  accountDialogOnLoad: 'accountDialogOnLoad',
  accountMergeOnLoad: 'accountMergeOnLoad',
  dbSidebarCollapsed: 'db-sidebar-collapsed',
  steamHidden: 'steam-hidden',
  viewedSuggestions: 'viewed-suggestions',
  suggestionSortBy: 'suggestion-sort-by',
  cocktailBar: 'cocktails:guest-bar',
  chunkReloadPath: 'chunk-reload-path',
  paletteRecentSearches: 'palette-recent-searches',
} as const

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS]

/**
 * Версия схемы данных в `localStorage`. Увеличивай только при несовместимом
 * изменении формата ключей из `VERSIONED_STORAGE_KEYS`: при смене значения они
 * сбрасываются при старте приложения (а не при каждом патч-деплое).
 */
export const STORAGE_SCHEMA_VERSION = '3.3.0'

/**
 * Ключи, которые сбрасываются при смене `STORAGE_SCHEMA_VERSION`. Список обязан
 * быть подмножеством `STORAGE_KEYS` — это проверяет тест `storage-keys.spec.ts`.
 */
export const VERSIONED_STORAGE_KEYS: readonly StorageKey[] = [
  STORAGE_KEYS.viewedSuggestions,
  STORAGE_KEYS.suggestionSortBy,
]
