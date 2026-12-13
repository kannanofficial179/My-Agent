const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
/** The person's photo, or their initials when there is none. */
export function PersonAvatar({ name, photo, size = 44 }: { name: string; photo?: string; size?: number }) {
  return photo
    ? <img src={photo} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
    : <div aria-hidden className="grid shrink-0 place-items-center rounded-full bg-accent/12 font-semibold text-accent" style={{ width: size, height: size, fontSize: size * 0.34 }}>{initials(name)}</div>
}
