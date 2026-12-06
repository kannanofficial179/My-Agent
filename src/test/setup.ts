import '@testing-library/jest-dom/vitest'
import 'fake-indexeddb/auto'

// Tests never touch the real network: link-name lookups fail fast like an offline device.
import { vi } from 'vitest'
vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('network disabled in tests'))))
