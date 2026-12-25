/// <reference types="vite/client" />
import type { TawnyBridge } from '../shared/contracts';

declare global {
  interface Window { tawny: TawnyBridge }
}
