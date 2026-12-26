/** Nothing people read in Hobbay names the services behind it. */
import { expect, it } from 'vitest'
const files = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const WORDS = /firebase|firestore|storage bucket|(?:firestore|storage)\.rules/i
it('no visible message uses the names of the services behind Hobbay', () => {
  const found: string[] = []
  for (const [path, text] of Object.entries(files)) {
    if (/\.test\.|emulators\.ts|globals\.d/.test(path)) continue
    text.split('\n').forEach((line, i) => {
      if (/^\s*(?:import|export \{|\*|\/\/|\/\*)/.test(line) || /console\.warn|import\(/.test(line)) return
      // sentences only: quoted or JSX text with a space in it, not identifiers, paths or comments
      for (const m of line.replace(/\/\*.*?\*\/|\s\/\/ .*$/g, '').matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`|>([^<>{}\n]*)</g)) { const s = m[1] ?? m[2] ?? m[3] ?? m[4] ?? ''; if (/\s/.test(s.trim()) && WORDS.test(s)) found.push(`${path}:${i + 1} ${s.slice(0, 80)}`) }
    })
  }
  expect(found).toEqual([])
})
