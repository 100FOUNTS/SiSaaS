import { describe, expect, it } from 'vitest'
import { SUPPORT_URL, supportUrl } from '../src/lib/support'

describe('supportUrl', () => {
  it('uses the configured default when the environment variable is absent', () => {
    expect(supportUrl({})).toBe(SUPPORT_URL)
  })

  it('accepts an HTTPS override', () => {
    const url = 'https://example.test/support?source=panel'
    expect(supportUrl({ SISAAS_SUPPORT_URL: url })).toBe(url)
  })

  it('hides support when the override is empty', () => {
    expect(supportUrl({ SISAAS_SUPPORT_URL: '' })).toBeNull()
  })

  it.each(['http://example.test', 'javascript:void(0)', 'not a URL'])('rejects %s', url => {
    expect(supportUrl({ SISAAS_SUPPORT_URL: url })).toBe(SUPPORT_URL)
  })
})
