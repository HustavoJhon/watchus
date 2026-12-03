import { describe, expect, it } from 'vitest'
import { isoToDateInputValue, toDateInputValue } from '@/lib/format'

describe('date input values', () => {
  it('formats a local date as yyyy-mm-dd', () => {
    expect(toDateInputValue(new Date(2026, 0, 5))).toBe('2026-01-05')
  })

  it('reads the local day of a timestamp, or nothing when invalid', () => {
    const noon = new Date(2026, 11, 3, 12).toISOString()
    expect(isoToDateInputValue(noon)).toBe('2026-12-03')
    expect(isoToDateInputValue('nope')).toBe('')
  })
})
