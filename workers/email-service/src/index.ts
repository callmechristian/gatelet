import {
  GATELET_HELLO_EMAIL,
  type EmailWorkerErrorPayload,
  type EmailWorkerSendPayload,
  isValidEmailAddress,
} from '../../../lib/email-service'

type SendEmailBinding = {
  send(message: {
    to: string | string[]
    from: string | { email: string; name: string }
    subject: string
    html?: string
    text?: string
    replyTo?: string | { email: string; name: string }
  }): Promise<{ messageId: string }>
}

type Env = {
  EMAIL: SendEmailBinding
}

function jsonError(status: number, error: string, message: string) {
  const payload: EmailWorkerErrorPayload = {
    ok: false,
    error,
    message,
  }

  return Response.json(payload, { status })
}

function isSendPayload(value: unknown): value is EmailWorkerSendPayload {
  if (!value || typeof value !== 'object') {
    return false
  }

  const payload = value as Partial<EmailWorkerSendPayload>

  return typeof payload.to === 'string' && typeof payload.subject === 'string' && typeof payload.text === 'string'
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'POST') {
      return jsonError(405, 'method_not_allowed', 'Use POST to send emails.')
    }

    const { pathname } = new URL(request.url)

    if (pathname !== '/send') {
      return jsonError(404, 'not_found', 'Email route not found.')
    }

    let body: unknown

    try {
      body = await request.json()
    } catch {
      return jsonError(400, 'invalid_json', 'Request body must be valid JSON.')
    }

    if (!isSendPayload(body)) {
      return jsonError(400, 'invalid_payload', 'Email requests must include to, subject, and text.')
    }

    const to = body.to.trim()
    const subject = body.subject.trim()
    const text = body.text.trim()
    const html = typeof body.html === 'string' ? body.html.trim() : ''
    const replyTo = typeof body.replyTo === 'string' ? body.replyTo.trim() : ''

    if (!isValidEmailAddress(to)) {
      return jsonError(400, 'invalid_email', 'Destination email address is invalid.')
    }

    if (!subject || !text) {
      return jsonError(400, 'invalid_payload', 'Email subject and body are required.')
    }

    if (replyTo && !isValidEmailAddress(replyTo)) {
      return jsonError(400, 'invalid_email', 'Reply-to email address is invalid.')
    }

    try {
      const result = await env.EMAIL.send({
        to,
        from: {
          email: GATELET_HELLO_EMAIL,
          name: 'Gatelet',
        },
        replyTo: replyTo || GATELET_HELLO_EMAIL,
        subject,
        text,
        html: html || undefined,
      })

      return Response.json({
        ok: true,
        messageId: result.messageId,
      })
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String(error.code)
        : 'email_send_failed'
      const message = error instanceof Error ? error.message : 'Email send failed.'

      return jsonError(code === 'E_RATE_LIMIT_EXCEEDED' ? 429 : 502, code, message)
    }
  },
}