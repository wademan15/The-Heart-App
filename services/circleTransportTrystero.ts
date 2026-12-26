/**
 * Heart circle over Trystero: public relays introduce the devices, then every
 * message goes straight from one device to the other over encrypted WebRTC.
 *
 * The only file that imports Trystero. Loaded when someone creates or joins a circle.
 */

import { getRelaySockets, joinRoom } from 'trystero';
import type { CircleTransport, CircleTransportHandlers } from './circleLink.ts';
import type { BeatBatch, CircleRequest, HeartState } from './circleProtocol.ts';

const APP_ID = 'wademan15.github.io/The-Heart-App';
const MAX_USERS = 8;
const REQUEST_TIMEOUT_MS = 5000;

/**
 * Relays see a hash of the room name. An 8-letter code hashed once could be guessed
 * offline, so the room name is a slow hash of the code instead of the code itself.
 */
async function roomNameFor(code: string): Promise<string> {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', text.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: text.encode(`${APP_ID}/circle`), iterations: 600_000 },
    key,
    128
  );
  return Array.from(new Uint8Array(bits), b => b.toString(16).padStart(2, '0')).join('');
}

const logFailure = (what: string) => (err: unknown) => console.debug(`Heart circle: ${what} not delivered`, err);

export async function createTrysteroTransport(
  code: string,
  handlers: CircleTransportHandlers
): Promise<CircleTransport> {
  const room = joinRoom(
    {
      appId: APP_ID,
      password: code,
      maxUsers: MAX_USERS,
      identity: 'none', // a fresh id each visit, nothing stored on the device
      maxReceiveBytes: 64 * 1024,
      relayConfig: { warnOnRelayFailure: false }
    },
    await roomNameFor(code)
  );

  const state = room.makeAction<HeartState>('heart');
  const beats = room.makeAction<BeatBatch>('beats');
  const ask = room.makeAction<CircleRequest>('ask', { kind: 'request' });

  state.onMessage((data, { peerId }) => handlers.onState(peerId, data));
  beats.onMessage((data, { peerId }) => handlers.onBeats(peerId, data));
  ask.onRequest((data, { peerId }) => handlers.onRequest(peerId, data) as never);
  room.onPeerJoin(({ peerId }) => handlers.onJoin(peerId));
  room.onPeerLeave(({ peerId }) => handlers.onLeave(peerId));
  room.onError(err => {
    if (err.code === 'peer-connect-failed') handlers.onBlocked(err.peerId);
    else if (err.code === 'room-full') handlers.onFull();
    else console.debug('Heart circle:', err.code, err.message);
  });

  return {
    sendState: (data, to) => void state.send(data, to ? { target: to } : undefined).catch(logFailure('state')),
    sendBeats: data => void beats.send(data).catch(logFailure('beats')),
    request: (peerId, data) => ask.request(data, { target: peerId, timeoutMs: REQUEST_TIMEOUT_MS }),
    relayOpen: () => Object.values(getRelaySockets()).some(s => s?.readyState === WebSocket.OPEN),
    leave: () => void room.leave().catch(logFailure('goodbye'))
  };
}
