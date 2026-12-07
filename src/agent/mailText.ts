/** Wording for a mail that was already fetched. Nothing leaves the device. */
export interface LastMail { from: string; subject: string; body: string; at: number; attachments: string[] }

/** Hides one-time codes and passwords before mail text is shown or remembered. */
export function redact(s: string): string {
  return s.replace(/\b(otp|one[- ]time (?:password|code)|verification code|security code|passcode|pin)\b([^\d]{0,30})\d{4,8}\b/gi, '$1$2••••••')
    .replace(/\b\d{4,8}\b(?=[^.]{0,30}\b(otp|verification code|one[- ]time|passcode)\b)/gi, '••••••')
    .replace(/\b(password|pwd)(\s*(?:is|:|=)\s*)\S+/gi, '$1$2••••••')
}

const sentences = (s: string) => s.split(/(?<=[.!?])\s+|\s{2,}/).map((x) => x.trim()).filter((x) => x.length > 15 && !/^(hi|hello|dear|regards|thanks|thank you)\b.{0,30}$/i.test(x))
const KEY = /\b(please|kindly|need|required?|request|deadline|by (?:mon|tue|wed|thu|fri|sat|sun|tomorrow|today|\d)|before|meeting|schedule|attached|confirm|review|approve|submit|payment|invoice|urgent|asap)\b/i

/** The few lines that matter, picked from the mail itself (no rewriting). */
export function keyLines(body: string, n: number): string[] {
  const all = sentences(body)
  const picked = [...all.filter((s) => KEY.test(s)), ...all].filter((s, i, a) => a.indexOf(s) === i).slice(0, n)
  return all.filter((s) => picked.includes(s)).map((s) => (s.length > 180 ? `${s.slice(0, 179)}…` : s))
}

export function explainMail(m: LastMail, o: { thanglish: boolean; short: boolean }): string {
  const lines = keyLines(m.body, o.short ? 1 : 3).map((l) => `• ${l}`).join('\n')
  const asks = /\b(please|kindly|need you|could you|can you|confirm|approve|submit|review|reply)\b/i.test(m.body)
  const files = m.attachments.join(', ')
  if (o.thanglish) {
    return [`Idhu ${m.from} anuppina mail. Vishayam: “${m.subject}”.`,
      lines ? `Mukkiyamaana points (mail-la irukkura maadhiriye):\n${lines}` : 'Mail-la padikka text illa.',
      asks ? 'Avanga ungakitta edho pannanum-nu ketkuraanga, so reply illa action thevaipadalaam.' : 'Action edhum clear-ah kekkala, information mail maadhiri theriyudhu.',
      files ? `Attachment: ${files}. Adhu ulla irukkuradha ennala padikka mudiyaadhu, open panni paarunga.` : '',
      'Note: offline assistant-aala full translation panna mudiyaadhu.'].filter(Boolean).join('\n')
  }
  return [`Mail from ${m.from} about “${m.subject}”.`,
    lines ? `Key lines:\n${lines}` : 'The mail has no readable text.',
    asks ? 'It seems to ask you to do something, so it may need a reply.' : 'It looks informational; I see no clear request.',
    files ? `Attachments: ${files}. I can’t read what is inside them; tap to download.` : ''].filter(Boolean).join('\n')
}
