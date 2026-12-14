export {
  P2PMultiplayerSession,
  toLegacyRoomState,
  type LocalPlayerProfile,
  type P2PSessionHandlers,
} from './net/session';
export type { SignalingStatus } from './net/signaling';

export function formatRoomCode(code: string): string {
  const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.length === 6 ? `${clean.slice(0, 3)}-${clean.slice(3)}` : clean;
}
