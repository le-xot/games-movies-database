import type { DialogState } from '@/components/dialog/composables/use-dialog'
import type MediaCard from '@/components/media/MediaCard.vue'

type ComponentOf = DialogState<typeof MediaCard>['component']
type _HasCardComponent = Exclude<ComponentOf, undefined> extends typeof MediaCard ? true : false

export const dialogComponentInference: _HasCardComponent = true
