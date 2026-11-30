/** What one tab tells the others, so they drop a session that is no longer theirs (§2.4). */
export type AuthMessage = { type: 'login'; userId: string } | { type: 'logout' }

const CHANNEL_NAME = 'uangku-auth'

let channel: BroadcastChannel | null | undefined

function getChannel() {
  if (channel === undefined) {
    channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL_NAME)
  }
  return channel
}

/** Tells the other tabs. The sending tab does not receive its own message. */
export function broadcastAuth(message: AuthMessage) {
  getChannel()?.postMessage(message)
}

/** Listens to the other tabs; returns the function that stops listening. */
export function onAuthMessage(handler: (message: AuthMessage) => void): () => void {
  const target = getChannel()
  if (!target) return () => {}
  const listener = (event: MessageEvent<AuthMessage>) => handler(event.data)
  target.addEventListener('message', listener)
  return () => target.removeEventListener('message', listener)
}
