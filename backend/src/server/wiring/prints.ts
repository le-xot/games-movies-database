import type { GatewayDeps } from '@backend/gateway'
import type { PrintService } from '@backend/modules/print/print.service'

export interface PrintServices {
  prints: PrintService
}

/** Порты 3D-мастерской: папки, карточки, обложки и билд-файлы. */
export function printPorts({ prints }: PrintServices): Pick<GatewayDeps, 'prints'> {
  return { prints }
}
