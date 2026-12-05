<script setup lang="ts">
import { Badge } from '@/components/ui/badge'
import { PLATFORM_REGISTRY } from '@/lib/platform-registry'
import type { UserAccount } from '@/pages/admin/composables/use-admin-users'

defineProps<{
  account: UserAccount
}>()
</script>

<template>
  <Badge variant="secondary" class="gap-1.5 text-xs">
    <component :is="PLATFORM_REGISTRY[account.platform].icon" class="size-3" />
    {{ account.platformLogin }}
  </Badge>
</template>
