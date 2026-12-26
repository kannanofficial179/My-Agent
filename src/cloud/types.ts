export type CloudKind = 'photo' | 'video' | 'file'

/** What is known about one stored file. The file itself stays in Firebase Storage at `path`. Times are in ms. */
export interface CloudFile {
  id: string
  ownerUid: string
  name: string
  path: string
  thumbPath: string | null
  kind: CloudKind
  mime: string
  size: number
  uploadedAt: number
  updatedAt: number
  /** The file's own date on the device it came from. */
  modifiedAt: number
  width: number | null
  height: number | null
  /** Seconds. */
  duration: number | null
  favourite: boolean
  folderId: string | null
  albumIds: string[]
  trashedAt: number | null
  viewedAt: number | null
  /** Where the video was left, in seconds. */
  position: number
}

/** A folder holds files (a file is in one folder). An album points at files (a file can be in many). */
export interface CloudFolder { id: string; ownerUid: string; kind: 'folder' | 'album'; name: string; parentId: string | null; createdAt: number; updatedAt: number }

export type View = 'all' | 'photos' | 'videos' | 'files' | 'albums' | 'folders' | 'recent' | 'viewed' | 'favourites' | 'activity' | 'trash' | 'storage'
export type Sort = 'newest' | 'oldest' | 'name' | 'size'
