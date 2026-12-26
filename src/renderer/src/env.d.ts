import type { TianyaoApi } from '../../shared/api'

declare global {
  interface Window {
    tianyao: TianyaoApi
  }
}

export {}
