import { Watch, useData, type Data } from '@/pages/Streaming'
import { useStage } from './stage'

const none: Data = { videos: [], collections: [], history: [] }
/** The one video player: full size on the Streaming pages, a mini player that keeps playing everywhere else. */
export default function VideoStage() {
  const data = useData(); const related = useStage((s) => s.related)
  return <Watch data={data ?? none} related={related} />
}
