import { useStudio } from '@/studio/store'
import type { Reply } from '../dialogue'
import type { PageContext } from './context'

type Run = (action: string, params: unknown) => Promise<Reply>
const cap = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase())
const TEMPLATE_WORDS: Record<string, string> = { coach: 'coach', 'life coach': 'coach', study: 'study', fitness: 'fitness', productivity: 'productivity', career: 'career', research: 'research', coding: 'coding', creative: 'creative' }
const TRAITS: [RegExp, Record<string, unknown>][] = [
  [/professional|formal/, { tone: 'professional' }], [/friendly|casual|warm/, { tone: 'friendly' }], [/concise|shorter|brief|short/, { length: 'concise' }], [/detailed|longer|thorough/, { length: 'detailed' }],
  [/motivational|encouraging/, { motivation: 'motivational' }], [/neutral|less motivational/, { motivation: 'neutral' }], [/direct|blunt/, { style: 'direct' }], [/explanatory|explain more/, { style: 'explanatory' }],
]

export async function studioFlow(t: string, page: PageContext, run: Run): Promise<Reply | null> {
  const S = useStudio.getState(); if (!S.loaded) await S.load()
  let m: RegExpExecArray | null
  const here = page.entity?.type === 'assistant' ? { id: page.entity.id } : null
  if ((m = /^(?:create|make|build|add)(?: me)?(?: a| an| new)? (?:(life coach|coach|study|fitness|productivity|career|research|coding|creative) )?assistant(?: (?:called|named))? ?(.*)$/.exec(t)) && (m[2] || m[1])) {
    const tpl = m[1] ? TEMPLATE_WORDS[m[1]] : undefined; const name = m[2]?.trim()
    return run('createAssistant', { name: cap(name || `${m[1]} helper`), template: tpl })
  }
  if (/^(?:show|list)(?: me)? (?:all )?(?:my )?assistants$|^which assistants do i have$/.test(t)) return run('getAssistants', {})
  if ((m = /^(?:switch|change|go) back to bobo$|^(?:talk|speak) to bobo$|^use bobo$/.exec(t))) return run('activateAssistant', { bobo: true })
  if ((m = /^(?:switch to|talk to|use|speak to|let me talk to) (.+?)$/.exec(t)) && S.find(m[1]).length) return run('activateAssistant', { query: m[1], use: true })
  if ((m = /^(?:set|make) (.+?) (?:as )?(?:my )?default(?: assistant)?$/.exec(t)) && !/^(?:the |my )?(?:light|dark|white|black|bright|night)(?: (?:screen|theme|mode|ui|background))?$/.test(m[1])) return /^bobo$/.test(m[1]) ? run('setDefaultAssistant', { bobo: true }) : run('setDefaultAssistant', { query: m[1] })
  if ((m = /^(?:turn off|deactivate|disable) (?:the )?(?:assistant )?(.+?)(?: assistant)?$/.exec(t)) && S.find(m[1]).length) return run('activateAssistant', { query: m[1], active: false })
  if ((m = /^(?:delete|remove) (?:the )?assistant (.+)$/.exec(t)) || (m = /^(?:delete|remove) (.+?) assistant$/.exec(t))) return run('deleteAssistant', { query: m[1] })
  if (here) {
    if ((m = /^make (?:this assistant|it|this) (?:a bit |a little |much |even )?(?:more |less )?(.+)$/.exec(t))) { const less = /\bless\b/.test(t); const hit = TRAITS.find(([re]) => re.test(m![1])); if (hit && !(less && !/neutral|motivational/.test(m[1]))) return run('updateAssistant', { id: here.id, ...(less && /motivational/.test(m[1]) ? { motivation: 'neutral' } : hit[1]) }) }
    if ((m = /^(?:rename|call) (?:this assistant|it) (?:to |as )?(.+)$/.exec(t))) return run('updateAssistant', { id: here.id, name: cap(m[1]) })
    if ((m = /^(?:reply|answer|speak|talk) (?:to me )?in (english|tamil|thanglish)$/.exec(t))) return run('updateAssistant', { id: here.id, language: m[1] })
  }
  if ((m = /^make (.+?) (?:more |less )?(professional|friendly|concise|detailed|direct|motivational)$/.exec(t)) && S.find(m[1]).length) return run('updateAssistant', { query: m[1], ...TRAITS.find(([re]) => re.test(m![2]))![1] })
  return null
}
