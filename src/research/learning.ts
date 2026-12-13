/** Learning videos: discovery through the official video search (the person's own restricted key), saved collections and a small history. */
import { getDb } from '@/db/db'
import { newId } from '@/lib/game'
import * as lib from '@/streaming/library'
import { getSearchKey, search, type Result } from '@/streaming/search'
import { terms } from './engine'

export interface LearningCollection { id: string; name: string; topic: string; /** Library video ids, in order. */ videoIds: string[]; createdAt: number; updatedAt: number }
export interface LearningEvent { id: string; videoId: string; title: string; topic: string; action: 'saved' | 'played'; at: number }
export interface LearningVideo extends Result { /** Why it was picked, from the real title, channel and length. */ why: string }

const rule = (topic: string, v: Result) => {
  const t = terms(topic); const title = v.title.toLowerCase(); const desc = (v.description ?? '').toLowerCase()
  const inTitle = t.filter((w) => title.includes(w)), inDesc = t.filter((w) => !title.includes(w) && desc.includes(w))
  const bits: string[] = []
  if (inTitle.length) bits.push(`its title mentions ${inTitle.slice(0, 3).map((x) => `“${x}”`).join(', ')}`)
  if (inDesc.length) bits.push(`the description covers ${inDesc.slice(0, 3).map((x) => `“${x}”`).join(', ')}`)
  if (v.durationSec) bits.push(v.durationSec < 600 ? `short (${Math.round(v.durationSec / 60)} min)` : `${Math.round(v.durationSec / 60)} min long`)
  if (/beginner|basics?|introduction|intro|for beginners|simple/.test(`${title} ${desc}`)) bits.push('aimed at beginners')
  return bits.length ? `Picked because ${bits.join('; ')}.` : 'A match for your search.'
}
export const MISSING_KEY = 'Finding learning videos needs your video search key: add it in Settings → Modules. Nothing was searched.'

/** Playable videos for a topic. Ones that cannot be embedded are left out and counted, not shown as playable. */
export async function findLearningVideos(topic: string, o: { more?: string } = {}): Promise<{ videos: LearningVideo[]; hidden: number; next?: string }> {
  if (!getSearchKey()) throw new Error(MISSING_KEY)
  const page = await search(topic, { type: 'video', pageToken: o.more })
  const videos = page.items.filter((i) => i.kind === 'video' && i.embeddable !== false)
  return { videos: videos.map((v) => ({ ...v, why: rule(topic, v) })), hidden: page.items.filter((i) => i.kind === 'video').length - videos.length, next: page.next }
}

export const listCollections = async () => (await (await getDb()).getAll('learningCollections')).sort((a, b) => b.updatedAt - a.updatedAt)
export async function createCollection(name: string, topic = ''): Promise<LearningCollection> {
  const n = name.trim(); if (!n) throw new Error('Name the collection.')
  const old = (await listCollections()).find((c) => c.name.toLowerCase() === n.toLowerCase()); if (old) return old
  const now = Date.now(); const row: LearningCollection = { id: newId(), name: n.slice(0, 60), topic: topic.trim().slice(0, 80), videoIds: [], createdAt: now, updatedAt: now }
  await (await getDb()).put('learningCollections', row); return row
}
export async function deleteCollection(id: string) { await (await getDb()).delete('learningCollections', id) }
const log = async (e: Omit<LearningEvent, 'id' | 'at'>) => { await (await getDb()).put('learningHistory', { ...e, id: newId(), at: Date.now() }) }
export const listLearningHistory = async () => (await (await getDb()).getAll('learningHistory')).sort((a, b) => b.at - a.at)

/** Keeps the video in the library (so it can be played in the app) and files it in a collection named after the topic. */
export async function saveLearningVideo(v: { id: string; title: string; channel?: string; durationSec?: number }, o: { collection?: string; topic?: string } = {}): Promise<{ videoId: string; collection: LearningCollection; already: boolean }> {
  const video = await lib.saveResult(v)
  const c = await createCollection(o.collection || o.topic || 'Learning', o.topic ?? '')
  const already = c.videoIds.includes(video.id)
  if (!already) { const next = { ...c, videoIds: [...c.videoIds, video.id], updatedAt: Date.now() }; await (await getDb()).put('learningCollections', next); await log({ videoId: video.id, title: video.title, topic: o.topic ?? c.topic, action: 'saved' }); return { videoId: video.id, collection: next, already } }
  return { videoId: video.id, collection: c, already }
}
export async function noteLearningPlay(videoId: string, title: string, topic = '') { await log({ videoId, title, topic, action: 'played' }) }
