/** One way to ask for a file's address, whichever of the two libraries it is in. */
import { isLocal, localUrl } from './local'
import { urlOf } from './store'
export const srcOf = (path: string, fresh = false) => (isLocal({ path }) ? localUrl(path) : urlOf(path, fresh))
