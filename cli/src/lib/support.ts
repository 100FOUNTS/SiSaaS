export const SUPPORT_URL = 'https://buy.stripe.com/6oUeVfdzp4hCez50Ek4wM01'

export function supportUrl(env = process.env): string | null {
  const override = env.SISAAS_SUPPORT_URL
  if (override === undefined) return SUPPORT_URL
  if (override === '') return null

  // This value becomes a link in the local panel, so only allow HTTPS destinations.
  try {
    if (new URL(override).protocol === 'https:') return override
  } catch {
    // A malformed override falls back to the default.
  }
  return SUPPORT_URL
}
