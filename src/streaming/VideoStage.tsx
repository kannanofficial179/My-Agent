import { Watch, useData, type Data } from '@/pages/Streaming'
import { FileStage } from './FileStage'
import { useVideo } from './player'
import { isYouTube } from './source'
import { useStage } from './stage'

const none: Data = { videos: [], collections: [], history: [] }
/** The one place a video plays. YouTube's: full size on the Streaming pages, a mini player that keeps playing everywhere else. A file: Hobbay's own file player. */
export default function VideoStage() {
  const data = useData(); const related = useStage((s) => s.related)
  const video = useVideo((s) => s.video)
  if (video && !isYouTube(video)) return <FileStage key={video.id} video={video} data={data ?? none} />
  return <Watch data={data ?? none} related={related} />
}
