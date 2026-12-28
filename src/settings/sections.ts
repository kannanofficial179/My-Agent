/** Every Settings page, how the home screen groups them, and what search can find on each. */
import { Bell, Bot, Globe, MonitorCog, Sparkles, Palette as Paint, Share2, Brain, Clapperboard, Database, CarFront, Gamepad2, Gauge, Info, Lock, Palette, Plug, Salad, UserRound, Volume2 } from 'lucide-react'

export const SECTIONS = [
  { id: 'account', label: 'Profile & account', hint: 'Name, Google sign-in, sync', icon: UserRound, find: ['Profile', 'Google sign-in', 'Sign out', 'Cloud backup and sync', 'Restore from cloud'] },
  { id: 'privacy', label: 'Privacy lock', hint: 'Fingerprint or PIN for chosen pages', icon: Lock, find: ['Page lock', 'Fingerprint and Face ID unlock', 'PIN', 'Auto-lock'] },
  { id: 'appearance', label: 'Personalize', hint: 'Colours, shapes, icons, theme', icon: Palette, find: ['Theme: light, dark or system', 'Accent colour', 'Background', 'Button shape', 'Corner radius', 'Icon style and shape', 'Reset appearance', 'Full screen', 'Install the app', 'Reduce motion', 'Board colours', 'Board coordinates', 'Legal-move dots', 'Highlight last move', 'Piece animations'] },
  { id: 'notifications', label: 'Notifications', hint: 'Phone alerts, alarm sound', icon: Bell, find: ['Notification permission', 'Test notification', 'Alarm and reminder sound'] },
  { id: 'assistant', label: 'Assistant', hint: 'Voice, focus, online features', icon: Bot, find: ['My assistants', 'Assistant Studio', 'Create an assistant', 'Default assistant', 'Listen for “Bobo” (wake word, microphone)', 'Speak replies aloud', 'Voice language', 'Listening timeout', 'Focus session length', 'Conversation history', 'Web search', 'Auto-fetch songs from YouTube', 'Online AI provider and API key', 'Automations'] },
  { id: 'control', label: 'Bobo Control', hint: 'Let Bobo operate Hobbay on screen', icon: MonitorCog, find: ['Enable Bobo Control', 'Allowed modules', 'Bobo plays chess', 'Automation history', 'Stop immediately', 'Shield Hobbay while Bobo works', 'Transformation effects', 'Animation intensity', 'Restore default'] },
  { id: 'browser', label: 'Browser', hint: 'Search, privacy, what Bobo may do', icon: Globe, find: ['Search provider', 'Homepage', 'Open last tabs at start', 'Browsing history', 'Clear browsing data', 'Bookmarks', 'Keep sites signed out', 'Cookies and site data', 'Pop-up windows', 'Downloads', 'Page analysis permission', 'Pause page analysis', 'Learn my browsing', 'Resource saving', 'Emergency stop', 'Disable Bobo in the browser', 'Browser diagnostics'] },
  { id: 'commands', label: 'Action Commands', hint: 'Your own words for every action', icon: Sparkles, find: ['Action Commands', 'Reset all commands', 'Test command', 'Your phrase', 'Custom trigger phrase'] },
  { id: 'memory', label: 'Memory', hint: 'What Bobo remembers', icon: Brain, find: ['Memories', 'Learning profile', 'Player profile', 'Play like me', 'Learn my language preference', 'Unfinished request'] },
  { id: 'modules', label: 'Modules', hint: 'Streaming (videos)', icon: Clapperboard, find: ['Enable Streaming', 'Watch history', 'Continue Watching', 'Playback position', 'YouTube API key', 'Clear recent searches'] },
  { id: 'share', label: 'Share & Nearby Sharing', hint: 'Send to nearby devices', icon: Share2, find: ['Enable Hobbay Share', 'Device visibility', 'Device display name', 'Allow incoming requests', 'Auto-accept trusted devices', 'NFC', 'QR pairing', 'Transfer history', 'Storage received', 'Clear sharing history', 'TURN relay', 'Blocked devices'] },
  { id: 'driving', label: 'Driving Mode', hint: 'Dashboard, detection, music, privacy', icon: CarFront, find: ['Enable Driving Mode', 'Automatic detection', 'Suggest Driving Mode', 'Day and night dashboard', 'Dashboard accent colour', 'Speedometer unit, km/h or mph', 'Steering wheel and road', 'Vehicle, car model and body colour', 'Steering wheel design', 'Saved designs', 'Landscape cockpit', 'Portrait-only layout', 'Dashboard display customization', 'Driving music', 'Driving profiles', 'Parked-only videos', 'Trip distance and journey history', 'Location permission', 'Reset Driving Mode'] },
  { id: 'nutrition', label: 'Nutrition & Wellness', hint: 'Show or hide it, reminders, privacy', icon: Salad, find: ['Enable Nutrition & Wellness', 'Water reminders', 'Meal logging reminders', 'Meal planning reminder', 'Weekly review reminder', 'Quiet hours', 'Food photo recognition permission', 'Preferred cuisine and food language', 'Export or delete nutrition data', 'Nutrition animations'] },
  { id: 'images', label: 'Image generation', hint: 'Free images in chat, your own API, storage', icon: Paint, find: ['Free daily images', 'Personal image API key', 'Image provider and model', 'Image storage and retention', 'Delete my creations', 'Generation history'] },
  { id: 'plugins', label: 'Plugins', hint: 'Mail, GitHub, Todoist and more', icon: Plug, find: ['Gmail and Google Calendar', 'Zoho Mail', 'Weather', 'Currency', 'GitHub', 'Todoist', 'Connected plugins', 'Plugin permissions'] },
  { id: 'games', label: 'Games', hint: 'Show, hide, reset', icon: Gamepad2, find: ['Default game on launch', 'Favorite and hidden games', 'Difficulty', 'Timed mode', 'Hints', 'Game sounds', 'Daily training goal', 'Training reminder', 'Reset game progress'] },
  { id: 'play', label: 'Sound & chess', hint: 'Volume, AI level, analysis', icon: Volume2, find: ['Sound effects', 'Volume', 'Autosave games', 'Confirm before resigning', 'Default AI level', 'AI personality', 'Analysis depth', 'Music streaming and buffer'] },
  { id: 'data', label: 'Your data', hint: 'Storage, backup, restore, delete', icon: Database, find: ['Storage used', 'Free up space', 'Export backup', 'Export games (PGN)', 'Restore from backup', 'Delete all data', 'Music diagnostics'] },
  { id: 'usage', label: 'API usage', hint: 'Limits and calls used today', icon: Gauge, find: ['API limits'] },
  { id: 'about', label: 'Updates & about', hint: 'Version and licences', icon: Info, find: ['Check for updates', 'Version and build', 'Licences', 'Offline use', 'Analytics and privacy'] },
] as const

export type Section = (typeof SECTIONS)[number]
export type SectionId = Section['id']

export const GROUPS: { title: string; ids: SectionId[] }[] = [
  { title: 'You', ids: ['account', 'privacy', 'appearance', 'notifications'] },
  { title: 'Bobo', ids: ['assistant', 'control', 'browser', 'commands', 'memory'] },
  { title: 'Apps & features', ids: ['nutrition', 'driving', 'modules', 'share', 'images', 'plugins', 'games', 'play'] },
  { title: 'Data & app', ids: ['data', 'usage', 'about'] },
]

/** Every word typed has to appear in the setting's name or its page's name. */
export function searchSettings(query: string): { section: Section; name: string }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return SECTIONS.flatMap((section) => [section.label, ...section.find]
    .filter((name) => words.every((w) => `${name} ${section.label}`.toLowerCase().includes(w)) && words.some((w) => name.toLowerCase().includes(w)))
    .map((name) => ({ section, name }))).slice(0, 20)
}
