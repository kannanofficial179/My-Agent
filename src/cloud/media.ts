/** One way to ask for a file's address, whichever of the two libraries it is in. A picture that is already an address stays as it is. */
import { isLocal, localUrl } from './local'
import { urlOf } from './store'
export const srcOf = (path: string, fresh = false) => (/^(data|https):/.test(path) ? Promise.resolve(path) : isLocal({ path }) ? localUrl(path) : urlOf(path, fresh))
