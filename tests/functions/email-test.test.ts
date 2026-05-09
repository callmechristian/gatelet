import { describe, expect, it, vi } from 'vitest'

import type { GateletEnv } from '../../lib/gates'
import { onRequestPost } from '../../functions/api/email/test'

function createContext(
  envOverrides: Partial<GateletEnv> = {},
  body: Record<string, unknown> | null = null,
  headers: HeadersInit = {},
) {
  return {
    env: {
      GATELET_ADMIN_API_KEY: 'admin-secret',
      ...envOverrides,
    },
    request: new Request('https://gatelet.test/api/email/test', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...headers,
      },
      body: body === null ? null : JSON.stringify(body),
    }),
  }
}

describe('onRequestPost email test', () => {
  it('rejects unauthorized requests', async () => {
    const response = await onRequestPost(createContext())

    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toEqual({
      ok: false,
      error: 'admin_forbidden',
      message: 'Admin email testing is not allowed.',
    })
  })

  it('rejects invalid recipient addresses', async () => {
    const response = await onRequestPost(
      createContext(
        {
          EMAIL_SERVICE: {
            fetch: vi.fn(),
          },
        },
        { to: 'nope', subject: 'Hello', message: 'Test' },
        { authorization: 'Bearer admin-secret' },
      ),
    )

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({
      ok: false,
      error: 'invalid_email',
      message: 'Provide a valid destination email address.',
    })
  })

  it('proxies a valid admin request to the email worker', async () => {
    const fetchMock = vi.fn(async (request: Request) => {
      expect(request.method).toBe('POST')
      expect(new URL(request.url).pathname).toBe('/send')
      await expect(request.json()).resolves.toEqual({
        to: 'recipient@example.com',
        subject: 'Custom subject',
        text: 'Body copy',
        replyTo: 'hello@gatelet.app',
      })

      return Response.json({
        ok: true,
        messageId: 'email_123',
      })
    })

    const response = await onRequestPost(
      createContext(
        {
          EMAIL_SERVICE: {
            fetch: fetchMock,
          },
        },
        {
          to: 'recipient@example.com',
          subject: 'Custom subject',
          message: 'Body copy',
        },
        { authorization: 'Bearer admin-secret' },
      ),
    )

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({
      ok: true,
      email: {
        to: 'recipient@example.com',
        from: 'hello@gatelet.app',
        subject: 'Custom subject',
        messageId: 'email_123',
      },
    })
  })
})