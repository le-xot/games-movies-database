import { acceptHMRUpdate } from 'pinia'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import { ROUTER_PATHS } from '@/router/router-paths'
import { createDialogStore } from '@/stores/create-dialog-store'

export const ACCOUNT_MERGE_ON_LOAD_KEY = STORAGE_KEYS.accountMergeOnLoad

export const useAccountMergeDialog = createDialogStore('global/use-account-merge-dialog')

const NON_APP_LAYOUT_PATHS = new Set<string>([ROUTER_PATHS.home, ROUTER_PATHS.pc])

/**
 * Возвращает безопасный внутренний путь внутри `AppLayout`, где смонтирован
 * `AccountMergeDialog`. Внешние/некорректные пути и страницы на `LayoutHome`
 * (`/` и `/pc`) сбрасываются на `/db/suggestion`.
 */
export function resolveMergeReturnUrl(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) {
    return ROUTER_PATHS.dbSuggestion
  }
  const pathname = raw.split(/[?#]/, 1)[0] ?? ''
  if (NON_APP_LAYOUT_PATHS.has(pathname) || pathname.startsWith('/auth/')) {
    return ROUTER_PATHS.dbSuggestion
  }
  return raw
}

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useAccountMergeDialog, import.meta.hot))
}
