import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'

const html = readFileSync(new URL('../src/panel/index.html', import.meta.url), 'utf8')
const script = html.match(/<script>([\s\S]*?)<\/script>/)![1]

async function renderPanel(supportUrl: string | null) {
  const ids = Array.from(html.matchAll(/id="([^"]+)"/g), match => match[1])
  const makeElement = () => ({
    hidden: true,
    attributes: new Map<string, string>(),
    appendChild() {},
    setAttribute(name: string, value: string) { this.attributes.set(name, value) },
    removeAttribute(name: string) { this.attributes.delete(name) },
  })
  const elements = new Map(ids.map(id => [id, makeElement()]))
  runInNewContext(script, {
    document: {
      getElementById: (id: string) => elements.get(id),
      createElement: makeElement,
      querySelectorAll: () => [],
      addEventListener() {},
    },
    location: { search: '' },
    URLSearchParams,
    sessionStorage: { getItem: () => 'test-token' },
    setInterval() {},
    fetch: async (path: string) => ({
      ok: true,
      text: async () => JSON.stringify(path === '/api/status' ? { support_url: supportUrl } : {}),
    }),
  })
  await new Promise<void>(resolve => setImmediate(resolve))
  return { footer: elements.get('support'), link: elements.get('support-link') }
}

it('shows a shared footer linking to the URL from panel status', async () => {
  const url = 'https://example.test/support'
  const { footer, link } = await renderPanel(url)

  expect(html).toMatch(/<\/main>\s*<footer\b[^>]*\bid="support"[^>]*\bhidden\b/)
  expect(html).toMatch(/<a id="support-link" target="_blank" rel="noopener noreferrer">/)
  expect(footer?.hidden).toBe(false)
  expect(link?.attributes.get('href')).toBe(url)
})

it('keeps the entire footer hidden when panel status sends null', async () => {
  const { footer, link } = await renderPanel(null)

  expect(footer?.hidden).toBe(true)
  expect(link?.attributes.has('href')).toBe(false)
})
