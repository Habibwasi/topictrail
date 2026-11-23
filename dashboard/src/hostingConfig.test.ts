// BAC-54 R-13, R-14: Firebase Hosting sends /v1 to the API on Cloud Run, and only /v1.
import { describe, expect, it } from 'vitest'
import raw from '../firebase.json?raw'

type Rewrite = { source: string; destination?: string; run?: { serviceId: string; region: string } }
type Header = { key: string; value: string }
type Hosting = { rewrites?: Rewrite[]; headers: { source: string; headers: Header[] }[] }

const hosting = (JSON.parse(raw) as { hosting: Hosting }).hosting

const BAC27_CSP =
  "default-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; " +
  "script-src 'self' https://apis.google.com; style-src 'self'; img-src 'self' data:; font-src 'self'; " +
  "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com; " +
  'frame-src https://*.firebaseapp.com https://accounts.google.com; upgrade-insecure-requests'

describe('firebase.json', () => {
  it('rewrites only /v1/** to the API service in the EU region', () => {
    expect(hosting.rewrites).toEqual([
      { source: '/v1/**', run: { serviceId: 'topictrail-api', region: 'europe-west1' } },
    ])
  })

  it('has no catch-all that would serve index.html for API paths', () => {
    for (const rewrite of hosting.rewrites ?? []) {
      expect(rewrite.destination).toBeUndefined()
      expect(rewrite.source).not.toMatch(/^\*\*|^\/\*\*/)
    }
  })

  it('keeps the BAC-27 security headers unchanged', () => {
    const all = hosting.headers.find((h) => h.source === '**')
    const csp = all?.headers.find((h) => h.key === 'Content-Security-Policy')
    expect(csp?.value).toBe(BAC27_CSP)
    expect(all?.headers.map((h) => h.key)).toEqual([
      'Content-Security-Policy',
      'X-Content-Type-Options',
      'Referrer-Policy',
      'Permissions-Policy',
    ])
  })
})
