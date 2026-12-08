import { useState } from 'react'
import { Button } from '@/components/ui'
import { saveKeyToGoogle, type KeyName } from '@/lib/cloudKeys'

export function SaveKey({ name }: { name: KeyName }) {
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null); const [busy, setBusy] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="primary" disabled={busy} onClick={async () => { setBusy(true); setResult(null); setResult(await saveKeyToGoogle(name)); setBusy(false) }}>{busy ? 'Saving…' : 'Save'}</Button>
      {result && <span role="status" className={result.ok ? 'text-sm text-accent' : 'text-sm text-muted'}>{result.message}</span>}
    </div>
  )
}
