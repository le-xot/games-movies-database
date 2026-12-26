<script setup lang="ts">
import { computed } from 'vue'
import { PLATFORM_REGISTRY } from '@/lib/platform-registry'
import type { UserAccount } from '@/pages/studio/composables/use-studio-users'

const props = defineProps<{
  account: UserAccount
}>()

const meta = computed(() => PLATFORM_REGISTRY[props.account.platform])
</script>

<template>
  <span
    class="text-foreground/90 inline-flex h-6 max-w-full items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] pr-2 pl-0.5 text-xs"
    :title="`${meta.label}: ${account.platformLogin}`"
  >
    <span
      class="flex size-5 shrink-0 items-center justify-center rounded-[4px]"
      :class="meta.badgeClass"
      aria-hidden="true"
    >
      <component :is="meta.icon" class="size-3" />
    </span>
    <span class="truncate font-medium">{{ account.platformLogin }}</span>
  </span>
</template>
