import '@testing-library/jest-dom/vitest'
import 'fake-indexeddb/auto'

// Tests never touch the real network: link-name lookups fail fast like an offline device.
import { vi } from 'vitest'
vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('network disabled in tests'))))

// The app default time zone is Asia/Kolkata; tests build "now" from local fields, so they run in the machine's own zone unless a test says otherwise.
import { DEFAULT_SETTINGS } from '@/db/types'
DEFAULT_SETTINGS.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
