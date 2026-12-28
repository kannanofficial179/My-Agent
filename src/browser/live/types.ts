/** What the live browser reports. The other side is companion/inpage.mjs and companion/browser.mjs. */
export interface Box { x: number; y: number; width: number; height: number }
export interface El {
  ref: number; role: string; name: string; box: number[]; /** On screen now. */ on: boolean; href?: string; blank?: boolean; disabled?: boolean; required?: boolean
  /** A password, code or card field: only ever typed in by the person. */ secret?: boolean; /** Such a field has something in it. */ filled?: boolean
  checked?: boolean; expanded?: boolean; selected?: boolean; value?: string; options?: string[]; type?: string; submit?: boolean; form?: number; frame?: string
}
export interface LiveForm { method: 'get' | 'post'; action: string; search: boolean; fields: { name: string; label: string; type: string; ref: number; required?: boolean; options?: string[] }[] }
export interface Look {
  url: string; title: string; description?: string; snap: string; status?: number; wall?: 'captcha' | 'login'; full?: boolean
  elements: El[]; blocks: { h?: number; text: string; id?: string; /** Its number in a numbered list. */ n?: number }[]; links: { text: string; url: string; ref: number; head?: boolean }[]
  forms: LiveForm[]; tables: { caption: string; rows: string[][] }[]; images: { /** The block it stands after. */ after?: number; url: string; alt: string; w: number; h: number }[]; contacts: string[]; scroll: { y: number; height: number; view: number }
}
export interface Act { page: Look; effect: 'navigated' | 'changed' | 'new-tab' | 'download' | 'dialog' | 'none'; added: string[]; events: { kind: string; id?: string; name?: string; text?: string; type?: string; url?: string }[]; value?: string; ok?: boolean; moved?: boolean }
