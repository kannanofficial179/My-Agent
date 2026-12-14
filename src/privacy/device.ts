/**
 * The device's own check (fingerprint, face or screen lock) through a WebAuthn platform authenticator. The app gets a
 * yes or no and a credential id; it never sees, and cannot store, any biometric data.
 */
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

export async function deviceAvailable(): Promise<boolean> {
  try { return !!window.isSecureContext && !!window.PublicKeyCredential && (await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()) } catch { return false }
}

export async function enrolDevice(): Promise<string> {
  const c = (await navigator.credentials.create({
    publicKey: {
      challenge: random(32), rp: { name: 'Hobbay' }, user: { id: random(16), name: 'Hobbay page lock', displayName: 'Hobbay page lock' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, attestation: 'none', timeout: 60_000,
    },
  })) as PublicKeyCredential | null
  if (!c) throw new Error('No credential was created.')
  return b64(c.rawId)
}

/** Resolves only when the authenticator says it verified the person. */
export async function verifyDevice(id: string, signal?: AbortSignal): Promise<void> {
  const challenge = random(32)
  const c = (await navigator.credentials.get({ signal, publicKey: { challenge, allowCredentials: [{ type: 'public-key', id: bytes(id), transports: ['internal'] }], userVerification: 'required', timeout: 60_000 } })) as PublicKeyCredential | null
  const r = c?.response as AuthenticatorAssertionResponse | undefined
  if (!c || !r || b64(c.rawId) !== id) throw new Error('That wasn’t the key this lock was set up with.')
  const client = JSON.parse(new TextDecoder().decode(r.clientDataJSON)) as { type?: string; challenge?: string }
  const flags = new Uint8Array(r.authenticatorData)[32] ?? 0
  if (client.type !== 'webauthn.get' || client.challenge !== b64(challenge) || !(flags & 0x04)) throw new Error('The device did not confirm it was you.')
}

export function deviceError(e: unknown): string {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'AbortError') return 'Cancelled or timed out. Try again, or use your PIN.'
  if (name === 'SecurityError') return 'This address can’t use device unlock (it needs https). Use your PIN.'
  if (name === 'NotSupportedError' || name === 'InvalidStateError') return 'This device can’t do that here. Use your PIN.'
  return e instanceof Error ? e.message : 'Device unlock failed. Use your PIN.'
}
