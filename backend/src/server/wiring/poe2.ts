import type { GatewayDeps } from '@backend/gateway'
import type { Poe2Service } from '@backend/modules/poe2/poe2.service'

export interface Poe2Services {
  poe2: Poe2Service
  poe2IngestKey: string | undefined
}

/** Порты PoE 2: обзор залёта, приём событий из `Client.txt` и настройка карточки. */
export function poe2Ports({
  poe2,
  poe2IngestKey,
}: Poe2Services): Pick<GatewayDeps, 'poe2' | 'poe2IngestKey'> {
  return { poe2, poe2IngestKey }
}
