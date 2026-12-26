/**
 * Runs inside a web page and describes what a person could see and use there. It changes nothing on the page: the elements are kept
 * in the returned handle, so a number given to Bobo always means the element it was given for. Hidden text is left out, which also
 * removes the usual hiding place for text aimed at an assistant.
 */
export function observe({ max }) {
  const els = [], elements = [], blocks = [], links = [], forms = [], tables = [], images = [], contacts = new Set(), formEls = [], seenLinks = new Set()
  const tidy = (s, n = 160) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
  const seen = (el) => { try { if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true })) return false } catch { /* older browser */ } const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 }
  /** Search engines wrap result addresses. This is where the link says it goes. */
  const plain = (h) => { try { const u = new URL(h), b = /bing\.com$/.test(u.hostname) && u.pathname === '/ck/a' && /^a1/.test(u.searchParams.get('u') || '') ? atob(u.searchParams.get('u').slice(2).replace(/-/g, '+').replace(/_/g, '/')) : /google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/url' ? u.searchParams.get('q') || u.searchParams.get('url') : /duckduckgo\.com$/.test(u.hostname) && u.pathname === '/l/' ? u.searchParams.get('uddg') : ''; return /^https?:\/\//.test(b || '') ? b : h } catch { return h } }
  const SECRET = /pass(?:word|code|wd)|\botp\b|one.?time|\bpin\b|cvv|cvc|card.?(?:no|num)|iban|account.?(?:no|number)|security.?code|aadhaar|\bssn\b/i
  const secret = (el) => el.type === 'password' || /^(?:cc-|one-time-code|current-password|new-password)/.test(el.autocomplete || '') || (/^(?:INPUT|TEXTAREA)$/.test(el.tagName) && SECRET.test(`${el.name} ${el.id} ${el.getAttribute('aria-label') || ''} ${el.placeholder || ''} ${el.labels?.[0]?.textContent || ''}`))
  const byIds = (el, a) => (el.getAttribute(a) || '').split(/\s+/).map((i) => i && el.getRootNode().getElementById?.(i)?.textContent).filter(Boolean).join(' ')
  /** Icon fonts draw a picture from a word ("expand_more") or a private character. Nobody sees that word, so it is not read. */
  const icons = new Map(), icon = (el) => { if (!icons.has(el)) { const t = el.childElementCount ? '' : el.textContent.trim(); icons.set(el, !!t && t.length < 40 && (/^[\uE000-\uF8FF]+$/.test(t) || /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(t) && /material (?:icons|symbols)|\bicons?\b|symbols/i.test(getComputedStyle(el).fontFamily))) } return icons.get(el) }
  const words = (el) => { const l = []; const go = (n) => { for (const c of n.childNodes) if (c.nodeType === 3) l.push(c.nodeValue); else if (c.nodeType === 1 && !/^(?:STYLE|SCRIPT|NOSCRIPT|TEMPLATE|SVG)$/i.test(c.tagName) && !icon(c) && getComputedStyle(c).display !== 'none') { l.push(' '); go(c); l.push(' ') } }; if (!icon(el)) go(el); return l.join('').replace(/\s+/g, ' ').trim() }
  const drawn = (el) => { const t = (el.innerText || '').trim(); return t && !icon(el) && ![...el.querySelectorAll('*')].slice(0, 60).some(icon) ? t : words(el) }
  const nameOf = (el) => {
    const field = /^(?:INPUT|SELECT|TEXTAREA)$/.test(el.tagName), button = /^(?:submit|button|reset|image)$/.test(el.type || '') && el.tagName === 'INPUT'
    const label = field && el.labels?.length ? [...el.labels].map((l) => { const c = l.cloneNode(true); c.querySelectorAll('input,select,textarea,button').forEach((x) => x.remove()); return c.textContent }).join(' ') : ''
    return tidy(byIds(el, 'aria-labelledby') || el.getAttribute('aria-label') || label || (button ? el.value || el.alt : '') || (!field ? drawn(el) : '') || [...el.querySelectorAll?.('img[alt],svg title') ?? []].map((x) => x.alt || x.textContent).join(' ') || el.placeholder || el.title || (!field ? ([el, ...el.querySelectorAll('*')].slice(0, 30).find(icon)?.textContent ?? '').replace(/_/g, ' ') : '') || (field ? (el.name || '').replace(/[_-]+/g, ' ') : ''), 120)
  }
  const ROLE = { A: 'link', BUTTON: 'button', SELECT: 'select', TEXTAREA: 'textbox', SUMMARY: 'button' }
  const roleOf = (el) => el.getAttribute('role') || (el.tagName === 'INPUT' ? ({ checkbox: 'checkbox', radio: 'radio', submit: 'button', button: 'button', image: 'button', reset: 'button', search: 'searchbox', range: 'slider', file: 'file' })[el.type] || 'textbox' : el.isContentEditable ? 'textbox' : ROLE[el.tagName] || 'button')
  const USE = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[role=switch],[role=combobox],[role=textbox],[role=searchbox],[contenteditable=""],[contenteditable=true],[onclick]'
  const formOf = (f) => { if (!f) return undefined; let i = formEls.indexOf(f); if (i < 0) { i = formEls.push(f) - 1; const m = (f.getAttribute('method') || 'get').toLowerCase(); let action = location.href; try { action = new URL(f.getAttribute('action') || '', location.href).href } catch { /* its own page */ } forms.push({ method: m === 'post' ? 'post' : 'get', action, fields: [], search: f.getAttribute('role') === 'search' || !!f.closest('[role=search]') || !!f.querySelector('input[type=search],[role=searchbox]') || /(?:^|[/_-])search/i.test(action) && m !== 'post' }) } return i }
  const add = (el) => {
    if (els.length >= max) return
    const r = el.getBoundingClientRect(), role = roleOf(el), name = nameOf(el), field = /^(?:textbox|searchbox|combobox|select|checkbox|radio|slider|file|switch)$/.test(role), hide = secret(el)
    if (!name && !field && el.type !== 'submit' && el.tagName !== 'BUTTON') return
    const e = { role, name, on: r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth, box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }
    if (el.tagName === 'A' && el.href) { e.href = plain(el.href); if (el.target === '_blank') e.blank = true }
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') e.disabled = true
    if (el.required || el.getAttribute('aria-required') === 'true') e.required = true
    if (hide) e.secret = true
    if (/^(?:checkbox|radio|switch)$/.test(role)) e.checked = el.checked ?? el.getAttribute('aria-checked') === 'true'
    if (el.hasAttribute('aria-expanded')) e.expanded = el.getAttribute('aria-expanded') === 'true'
    if (el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current')) e.selected = true
    if (el.tagName === 'SELECT') { e.options = [...el.options].slice(0, 60).map((o) => tidy(o.text, 60)); e.value = tidy(el.selectedOptions[0]?.text, 60) } else if (field && !hide && !e.checked && role !== 'file') { const v = el.value ?? (el.isContentEditable ? el.innerText : ''); if (v && !/^(?:checkbox|radio|switch)$/.test(role)) e.value = tidy(v, 120) } else if (hide && el.value) e.filled = true
    if (/^(?:date|time|datetime-local|month|week|email|tel|number|url)$/.test(el.type || '')) e.type = el.type
    const submit = (el.tagName === 'BUTTON' && (el.type || 'submit') === 'submit' || el.tagName === 'INPUT' && /^(?:submit|image)$/.test(el.type)) && !!el.form; if (submit) e.submit = true
    const f = formOf(el.form); if (f !== undefined) { e.form = f; if (field && forms[f].fields.length < 40) forms[f].fields.push({ name: el.name || name, label: name, type: hide ? 'secret' : el.type || role, ref: els.length, ...(e.required ? { required: true } : {}), ...(e.options ? { options: e.options } : {}) }) }
    elements.push({ ref: els.length, ...e }); els.push(el)
  }
  // ---------- one pass over what is drawn, open shadow roots included
  const BLOCKED = /^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|IFRAME|CANVAS|OBJECT|HEAD)$/i, groups = new Map(); let nodes = 0
  const blockOf = (n) => { let p = n; while (p && p !== document.body) { const d = getComputedStyle(p).display; if (d !== 'inline' && d !== 'contents') return p; p = p.parentElement || p.getRootNode().host } return p || document.body }
  // a row of facts is read as one line, so “Warranty” keeps its “2 years”; tables used only for layout are not
  const data = new Map(), isData = (t) => { if (!t) return false; if (!data.has(t)) data.set(t, t.rows.length > 1 && !t.querySelector('table,form') && t.innerText.length / t.rows.length < 400); return data.get(t) }
  const walk = (root, inUse) => {
    for (const n of root.childNodes) {
      if (++nodes > 25000) return
      if (n.nodeType === 3) { const t = n.nodeValue; if (t && /\S/.test(t) && n.parentElement && !icon(n.parentElement)) { const cell = n.parentElement.closest('td,th'), b = cell && isData(cell.closest('table')) ? cell.parentElement : blockOf(n.parentElement); let g = groups.get(b); if (!g) groups.set(b, (g = { text: '', linked: 0, all: 0 })); if (cell && g.cell && g.cell !== cell) g.text += b.cells?.length === 2 ? ': ' : ' · '; g.cell = cell; g.text += t; const k = t.replace(/\s+/g, ' ').trim().length; g.all += k; if (inUse) g.linked += k } continue }
      if (n.nodeType !== 1 || BLOCKED.test(n.tagName)) continue
      const use = n.matches(USE), box = n.tagName === 'SELECT' || n.tagName === 'TEXTAREA'
      let vis = true; try { vis = getComputedStyle(n).display === 'contents' || n.checkVisibility({ visibilityProperty: true, opacityProperty: true }) } catch { vis = seen(n) }
      if (!vis) { if (use && /^(?:checkbox|radio)$/.test(n.type || '') && n.labels?.[0] && seen(n.labels[0])) add(n); continue }
      if (use && seen(n)) add(n)
      else if (!use && !inUse && n.childElementCount < 4 && n.tagName !== 'LABEL' && !n.querySelector(USE) && getComputedStyle(n).cursor === 'pointer' && getComputedStyle(n.parentElement || n).cursor !== 'pointer' && seen(n)) add(n)
      if (n.tagName === 'BR') { groups.get(blockOf(n.parentElement || n)) && (groups.get(blockOf(n.parentElement || n)).text += ' '); continue }
      if (box) continue
      if (n.shadowRoot) walk(n.shadowRoot, inUse || use); walk(n, inUse || use)
    }
  }
  if (document.body) walk(document.body, false)
  let size = 0; const numbered = new Set(), at = []
  for (const [el, g] of groups) {
    const text = tidy(g.text, 1200).replace(/ ([.,;:!?])(?= |$)/g, '$1'), h = el.closest?.('h1,h2,h3,h4,h5,h6,[role=heading]'), level = h ? Number(/^H(\d)$/.exec(h.tagName)?.[1] ?? h.getAttribute('aria-level') ?? 2) : 0
    if (text.length < 2 || !level && g.linked >= g.all * .85 && text.length < 160 || blocks.at(-1)?.text === text || size > 30000 || blocks.length > 500) continue
    size += text.length; const id = el.id || h?.id, li = el.closest?.('ol > li'), n = li && !level && !numbered.has(li) ? [...li.parentElement.children].filter((x) => x.tagName === 'LI').indexOf(li) + (li.parentElement.start || 1) : 0; if (n) numbered.add(li); if (blocks.length < 500) at.push([el, blocks.length]); blocks.push({ ...(level ? { h: level } : {}), text, ...(id ? { id } : {}), ...(n ? { n } : {}) })
  }
  for (const [i, el] of els.entries()) if (el.tagName === 'A' && /^https?:/.test(el.href)) { const text = tidy(elements[i].name, 140), url = elements[i].href, key = `${url} ${text}`; if (text.length < 2 || seenLinks.has(key) || links.length >= 200) continue; seenLinks.add(key); links.push({ text, url, ref: i, ...(el.querySelector('h1,h2,h3,h4') || el.closest('h1,h2,h3,h4') ? { head: true } : {}) }) }
  for (const a of document.querySelectorAll('a[href^="mailto:"],a[href^="tel:"]')) if (contacts.size < 12) try { contacts.add(decodeURIComponent(a.getAttribute('href').replace(/^\w+:/, '').split('?')[0]).trim()) } catch { /* odd address */ }
  for (const t of document.querySelectorAll('table')) { if (tables.length >= 5 || t.rows.length < 2 || t.querySelector('table') || !seen(t)) continue; const rows = [...t.rows].slice(0, 40).map((r) => [...r.cells].slice(0, 10).map((c) => tidy(c.innerText, 90))); if (Math.max(...rows.map((r) => r.length)) > 1) tables.push({ caption: tidy(t.caption?.innerText, 90), rows }) }
  for (const m of document.images) { const r = m.getBoundingClientRect(); if (images.length < 24 && /^https:/.test(m.currentSrc || m.src) && r.width >= 120 && r.height >= 80 && seen(m)) images.push({ after: at.find(([el]) => m.closest('ol > li')?.contains(el))?.[1] ?? at.reduce((k, [el, i]) => (el.compareDocumentPosition(m) & 4 ? i : k), -1), url: m.currentSrc || m.src, alt: tidy(m.alt || m.closest('figure')?.querySelector('figcaption')?.innerText, 160), w: m.naturalWidth, h: m.naturalHeight }) }
  const top = document.scrollingElement || document.documentElement, meta = document.querySelector('meta[name=description i],meta[property="og:description"]')?.content
  return { els, info: { url: location.href, title: tidy(document.title, 200), description: tidy(meta, 400), elements, blocks, links, forms, tables, images, contacts: [...contacts], scroll: { y: Math.round(top.scrollTop), height: top.scrollHeight, view: innerHeight }, full: els.length >= max } }
}
/** Cheap mark of how the page looks now, to tell when it has stopped changing. */
export const pulse = () => `${document.readyState}|${document.body?.innerText.length ?? 0}|${document.getElementsByTagName('*').length}|${location.href}`
