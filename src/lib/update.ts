/** "Update app": compare this copy with the newest code on GitHub, then install the newest published version. */
/** A GitHub Pages address (https://<owner>.github.io/<repo>/) already names the repository, so no build-time setting is needed. */
function repoFromAddress(): string {
  try {
    const m = location.hostname.match(/^([^.]+)\.github\.io$/i); const repo = location.pathname.split('/').filter(Boolean)[0]
    return m && repo ? `${m[1]}/${repo}` : ''
  } catch { return '' }
}
export const appInfo = {
  commit: typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : '',
  built: typeof __APP_BUILT__ === 'string' ? __APP_BUILT__ : '',
  repo: (typeof __APP_REPO__ === 'string' && __APP_REPO__) || repoFromAddress(),
  branch: typeof __APP_BRANCH__ === 'string' ? __APP_BRANCH__ : 'main',
}
export const shortSha = (s: string) => s.slice(0, 7)

export type UpdateCheck =
  | { state: 'latest'; sha: string; message: string; date: string }
  | { state: 'available'; sha: string; message: string; date: string }
  | { state: 'error'; message: string }

/** Asks GitHub's public API for the newest commit on the branch. Only the repository name leaves the device. */
export async function checkForUpdate(f: typeof fetch = fetch): Promise<UpdateCheck> {
  if (!appInfo.repo) return { state: 'error', message: 'This build doesn’t know which GitHub repository it came from.' }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { state: 'error', message: 'You’re offline. Connect to the internet to check for updates.' }
  try {
    const res = await f(`https://api.github.com/repos/${appInfo.repo}/commits/${appInfo.branch}`, { headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
    if (res.status === 404) return { state: 'error', message: 'GitHub couldn’t find that repository — it may be private. Updates need a public repository.' }
    if (res.status === 403 || res.status === 429) return { state: 'error', message: 'GitHub is limiting requests right now. Try again in a few minutes.' }
    if (!res.ok) return { state: 'error', message: `GitHub answered with an error (${res.status}).` }
    const j = (await res.json()) as { sha?: string; commit?: { message?: string; committer?: { date?: string } } }
    if (!j.sha) return { state: 'error', message: 'GitHub’s answer was not understood.' }
    const info = { sha: j.sha, message: (j.commit?.message ?? '').split('\n')[0].slice(0, 120), date: j.commit?.committer?.date ?? '' }
    const current = appInfo.commit
    const newer = current ? current !== j.sha : (!!info.date && !!appInfo.built && new Date(info.date) > new Date(appInfo.built))
    return { state: newer ? 'available' : 'latest', ...info }
  } catch { return { state: 'error', message: 'Couldn’t reach GitHub. Check your connection and try again.' } }
}

/**
 * Installs the newest published version of the app: asks the browser to re-download it, waits for the new copy to take over,
 * then reloads. Your data is untouched (it lives in the browser database, not in the app files).
 */
export async function installUpdate(): Promise<'reloading' | 'no-service-worker'> {
  const reg = await navigator.serviceWorker?.getRegistration()
  if (!reg) { location.reload(); return 'no-service-worker' }
  await reg.update()
  const w = reg.installing ?? reg.waiting
  if (w) await new Promise<void>((resolve) => {
    if (w.state === 'activated') return resolve()
    w.addEventListener('statechange', () => { if (w.state === 'activated' || w.state === 'redundant') resolve() })
    setTimeout(resolve, 20_000)
  })
  location.reload(); return 'reloading'
}
