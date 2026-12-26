import { describe, expect, it } from 'vitest'
import { hideSecrets } from './secrets'
describe('passwords written in chat', () => {
  it('are taken out of sign-in requests', () => { expect(hideSecrets('check https://a.example/login\n\nusername : 12 , password : "Ab c@1" and test it')).toBe('check https://a.example/login\n\nusername : 12 , password : •••••• and test it'); expect(hideSecrets('log in with password is hunter2')).toBe('log in with password is ••••••'); expect(hideSecrets('user id: 7 pwd=x9!')).toBe('user id: 7 pwd=••••••') })
  it('leave other messages alone', () => { for (const t of ['take a note: wifi password: abc123', 'my password is not working', 'How to password protect an Excel file?', 'https://a.example log in it']) expect(hideSecrets(t)).toBe(t) })
})
