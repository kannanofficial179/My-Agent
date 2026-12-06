/** Phone (system) notifications through the service worker. They only appear while the app is in the background or the screen is off;
 *  while you are using the app, the in-app banner is shown instead. Needs the user's permission (Settings → Phone notifications). */
export const sysNotifySupported = () => typeof Notification !== 'undefined' && typeof navigator !== 'undefined' && 'serviceWorker' in navigator
export const sysNotifyState = (): 'unsupported' | 'granted' | 'denied' | 'default' => (sysNotifySupported() ? Notification.permission : 'unsupported')

export async function enableSysNotify(): Promise<'granted' | 'denied' | 'default' | 'unsupported'> {
  if (!sysNotifySupported()) return 'unsupported'
  try { return await Notification.requestPermission() } catch { return Notification.permission }
}

export async function sysNotify(title: string, body: string | undefined, to?: string): Promise<boolean> {
  if (!sysNotifySupported() || Notification.permission !== 'granted' || typeof document === 'undefined' || !document.hidden) return false
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    if (!reg) return false
    await reg.showNotification(title, { body, icon: `${import.meta.env.BASE_URL}icon-192.png`, badge: `${import.meta.env.BASE_URL}favicon-48.png`, tag: `${title}|${body ?? ''}`, data: { to: to ?? '/' }, requireInteraction: false })
    return true
  } catch { return false }
}
