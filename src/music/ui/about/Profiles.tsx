/** EntityProfileSheet content: a person (ArtistProfile) or a film (MovieProfile). */
import { useState, type ReactNode } from 'react'
import { Clapperboard, ListMusic, User } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { choosePerson, filmProfile, personProfile, resolvePerson, sourceUrl, type PersonProfile, type Ref } from '../../info/entities'
import { ROLE_LABEL, playlistOfFilm, songsBy, songsOfFilm, type LibrarySong, type Role } from '../../info/metadata'
import { ensureFetch } from '../../info/sources'
import { usePlayer } from '../../player'
import { findFilms } from '../../soundtrack'
import { SmartMusicArtwork } from '../SmartMusicArtwork'
import { useLibrary } from '../parts'
import { Bio, Line, Lines, Loading, Names, Problem, Section, Songs, Sources, useLoad, type Go, type View } from './parts'

function Head({ image, stand, title, sub, children }: { image?: string; stand: ReactNode; title: string; sub?: string; children?: ReactNode }) {
  const box = 'h-24 w-24 shrink-0 overflow-hidden rounded-[18px] shadow-[0_14px_30px_-16px_rgba(0,0,0,.45)] min-[390px]:h-28 min-[390px]:w-28'
  const placeholder = <span className={`${box} grid place-items-center bg-accent/10 text-accent`}>{stand}</span>
  return (
    <div className="flex items-center gap-4">
      {image ? <span className={`${box} relative bg-accent/10`}><SmartMusicArtwork url={image} className="absolute inset-0 h-full w-full" fallback={<span className="grid h-full w-full place-items-center text-accent">{stand}</span>} /></span> : placeholder}
      <div className="min-w-0"><h2 className="break-words text-[22px] font-semibold leading-[1.2] tracking-tight">{title}</h2>{sub && <p className="mt-0.5 break-words text-[14px] text-muted">{sub}</p>}{children}</div>
    </div>
  )
}

/** The people on the same songs, in the other role. */
function together(songs: LibrarySong[], field: 'singers' | 'composers', not: string[]) {
  const skip = new Set(not.map((n) => n.toLowerCase()))
  const count = new Map<string, number>()
  for (const s of songs) for (const n of s[field]) if (!skip.has(n.toLowerCase())) count.set(n, (count.get(n) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n]) => n)
}

type Person = Extract<View, { kind: 'person' }>
export function ArtistProfile({ view, songs, go }: { view: Person; songs: LibrarySong[]; go: Go }) {
  const [chosen, setChosen] = useState(view.id)
  const { data, error, loading, retry } = useLoad(async (): Promise<{ profile?: PersonProfile; options?: { id: string; name: string; description?: string }[] }> => {
    let id = chosen
    if (!id) {
      const r = await resolvePerson(view.name, view.role, { page: view.page })
      if (r.status === 'ambiguous') return { options: r.options }
      if (r.status === 'notFound') return {}
      id = r.id
    }
    return { profile: await personProfile(id, view.role) }
  }, `${view.name}|${view.role}|${chosen ?? ''}`)
  const p = data?.profile
  // what you can play is known from this device, whether or not a profile could be read
  const names = p ? [view.name, ...p.names] : [view.name]
  const mine = songsBy(songs, names, view.role)
  const role = ROLE_LABEL[view.role]
  const otherField = view.role === 'singer' ? 'composers' : view.role === 'composer' ? 'singers' : undefined
  const others = otherField ? together(mine, otherField, names) : []
  const films = [...new Map(mine.filter((s) => s.movie).map((s) => [s.movie!.toLowerCase(), { title: s.movie!, page: s.page, year: s.year }])).values()].slice(0, 10)

  return (
    <div data-testid="artist-profile">
      <Head image={p?.image?.url} stand={<User size={34} strokeWidth={1.5} />} title={p?.name ?? view.name} sub={p?.tamil && p.tamil !== p.name ? p.tamil : undefined}>
        <p className="mt-1 text-[12.5px] font-medium text-accent">{p?.roles.length ? p.roles.join(' · ') : role}</p>
      </Head>
      {loading && <Loading what="Looking up this profile…" />}
      {error && <Problem message={error} retry={retry} />}
      {data?.options && (
        <Section title={`Which ${view.name}?`}>
          <p className="text-[13.5px] text-muted">More than one person could be meant. Pick the right one.</p>
          <Lines>{data.options.map((o) => <Line key={o.id} onClick={() => { choosePerson(view.name, view.role, view.page, o.id); setChosen(o.id) }}>{o.name}<span className="block text-[13px] text-muted">{o.description ?? 'No description'}</span></Line>)}</Lines>
        </Section>
      )}
      {data && !p && !data.options && <Problem message={`I couldn’t verify who “${view.name}” is, so there’s no profile to show.`} />}
      {p && (
        <>
          {p.problems.map((m) => <Problem key={m} message={m} retry={retry} />)}
          <Section title="Biography">{p.bio ? <Bio text={p.bio} /> : p.description ? <Bio text={p.description} /> : <p className="text-[14px] text-muted">No verified biography found.</p>}</Section>
          {p.languages.length > 0 && <Section title="Languages"><p className="text-[15px]">{p.languages.join(', ')}</p></Section>}
        </>
      )}
      <Section title={`Songs in Hobbay as ${role.toLowerCase()}`}><Songs songs={mine} empty={view.role === 'singer' || view.role === 'composer' || view.role === 'lyricist' ? 'None of your playable songs credit them in this role.' : 'Songs are listed for singers, composers and lyricists.'} /></Section>
      {films.length > 0 && <Section title="Their films in Hobbay"><Lines>{films.map((f) => <Line key={f.title} onClick={() => go({ kind: 'movie', ...f })}>{f.title}</Line>)}</Lines></Section>}
      {p && p.works.length > 0 && <Section title={`Notable films as ${role.toLowerCase()}`}><Lines>{p.works.map((w) => <Line key={w.page ?? w.title} onClick={() => go({ kind: 'movie', title: w.title, page: w.page, year: w.year })}>{w.title}{w.year ? <span className="text-muted"> · {w.year}</span> : null}</Line>)}</Lines></Section>}
      {others.length > 0 && <Section title={view.role === 'singer' ? 'Composers on these songs' : 'Singers on these songs'}><Lines>{others.map((n) => <Line key={n} onClick={() => go({ kind: 'person', name: n, role: view.role === 'singer' ? 'composer' : 'singer', page: mine.find((s) => s[otherField!].includes(n))?.page })}>{n}</Line>)}</Lines></Section>}
      {p && <Sources page={p.page ? sourceUrl(p.page) : undefined} wikidata={sourceUrl(undefined, p.id)} image={p.image} />}
    </div>
  )
}

type Movie = Extract<View, { kind: 'movie' }>
export function MovieProfile({ view, songs, go, onLeave }: { view: Movie; songs: LibrarySong[]; go: Go; onLeave: () => void }) {
  const navigate = useNavigate()
  const { playlists } = useLibrary()
  const [page, setPage] = useState(view.page)
  const { data, error, loading, retry } = useLoad(async () => {
    if (page) return { film: await filmProfile({ page, title: view.title, year: view.year }) }
    ensureFetch()
    const films = await findFilms([view.title, view.year].filter(Boolean).join(' '))
    return films.length === 1 ? { film: await filmProfile(films[0]) } : { options: films }
  }, `${page ?? view.title}`)
  const f = data?.film
  const title = f?.title ?? view.title
  const list = playlistOfFilm(playlists, title, page ?? f?.page)
  const mine = songsOfFilm(songs, title, page ?? f?.page)
  const poster = (list?.art?.provider ? list.art : undefined) ?? f?.poster
  const refs = (label: string, items: Ref[], role: Role) => <Names label={label} role={role} items={items} text={(r) => r.name} open={(r) => go({ kind: 'person', name: r.name, id: r.id, role, page: f?.page })} />
  const open = () => { onLeave(); usePlayer.getState().setFullscreen(false); navigate(`/music?open=${encodeURIComponent(list!.id)}`) }

  return (
    <div data-testid="movie-profile">
      <Head image={poster?.url} stand={<Clapperboard size={34} strokeWidth={1.5} />} title={title} sub={f?.tamil && f.tamil !== title ? f.tamil : undefined}>
        <p className="mt-1 text-[12.5px] font-medium text-accent">{[f?.year ?? view.year, f?.languages.join(', ')].filter(Boolean).join(' · ') || 'Film'}</p>
      </Head>
      {list && <div className="mt-4"><Lines><Line onClick={open}><span className="inline-flex items-center gap-2 font-medium text-accent"><ListMusic size={16} />Open soundtrack playlist</span></Line></Lines></div>}
      {loading && <Loading what="Looking up this film…" />}
      {error && <Problem message={error} retry={retry} />}
      {data?.options && (data.options.length ? (
        <Section title="Which film?"><Lines>{data.options.slice(0, 6).map((o) => <Line key={o.page} onClick={() => setPage(o.page)}>{o.title}{o.year ? ` (${o.year})` : ''}<span className="block text-[13px] text-muted">{o.description}</span></Line>)}</Lines></Section>
      ) : <Problem message={`I couldn’t find a film called “${view.title}” that I can verify.`} />)}
      {f && (
        <>
          {f.problems.map((m) => <Problem key={m} message={m} retry={retry} />)}
          <Section title="About the film">{f.about ? <Bio text={f.about} /> : <p className="text-[14px] text-muted">No verified description found.</p>}</Section>
          {(f.directors.length > 0 || f.cast.length > 0 || f.composers.length > 0 || f.producers.length > 0 || f.companies.length > 0) && (
            <Section title="Credits">
              <Lines>
                {refs('Director', f.directors, 'director')}
                {refs('Composer', f.composers, 'composer')}
                {refs('Producer', f.producers, 'producer')}
                {f.companies.length > 0 && <Line label="Production">{f.companies.join(', ')}</Line>}
                {refs('Cast', f.cast, 'cast')}
              </Lines>
            </Section>
          )}
        </>
      )}
      <Section title="Soundtrack in Hobbay"><Songs songs={mine} empty="No playable songs from this film yet." /></Section>
      {f && <Sources page={sourceUrl(f.page)} wikidata={sourceUrl(undefined, f.id)} image={poster} />}
    </div>
  )
}
