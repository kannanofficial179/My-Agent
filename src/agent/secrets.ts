/** A password written in a sign-in request (“… user: 12, password: x”) is taken out before the message is saved, read or sent anywhere. A note about one is the person's own and stays. */
export function hideSecrets(t: string): string {
  if (/^\W*(?:(?:please|can you|bobo)\W+)*(?:take|make|add|save|create|write|remember|note|remind)\b/i.test(t) || !/https?:\/\/|\b(?:log|sign)[ -]?in\b|\blogin\b|\b(?:user ?(?:name|id)?|(?:employee|emp|login) ?id|e-?mail)\s*[:=]/i.test(t)) return t
  return t.replace(/(\b(?:pass(?:word|code|wd)?|pwd|pin|otp)\b\s*(?:[:=]|is\b[:\s]|-\s)\s*)(?:"[^"\n]+"|“[^”\n]+”|'[^'\n]+'|\S+)/gi, '$1••••••')
}
