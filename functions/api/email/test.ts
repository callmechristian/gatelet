import {
  GATELET_HELLO_EMAIL,
  type AdminEmailTestRequest,
  type EmailWorkerResponsePayload,
  isValidEmailAddress,
  normalizeMultilineText,
  normalizeSingleLineText,
} from '../../../lib/email-service'
import {
  errorResponse,
  isAdminApiRequestAuthorized,
  readJsonBody,
  type GateletEnv,
} from '../../../lib/gates'

const DEFAULT_EMAIL_SUBJECT = 'Gatelet email delivery test'
const DEFAULT_EMAIL_MESSAGE = [
  'This is a transactional delivery test from Gatelet.',
  '',
  'If you received this message, the Cloudflare Email Service worker is reachable from Pages Functions.',
].join('\n')

export async function onRequestPost(context: {
  env: GateletEnv
  request: Request
}) {
  if (!isAdminApiRequestAuthorized(context.request, context.env)) {
    return errorResponse(403, 'admin_forbidden', 'Admin email testing is not allowed.')
  }

  if (!context.env.EMAIL_SERVICE) {
    return errorResponse(
      503,
      'email_unavailable',
      'Email service binding unavailable. Deploy the gatelet-email-service worker and bind EMAIL_SERVICE.',
    )
  }

  const body = await readJsonBody<AdminEmailTestRequest>(context.request)

  if (!body) {
    return errorResponse(400, 'invalid_json', 'Request body must be valid JSON.')
  }

  const to = normalizeSingleLineText(body.to)

  if (!isValidEmailAddress(to)) {
    return errorResponse(400, 'invalid_email', 'Provide a valid destination email address.')
  }

  const subject = normalizeSingleLineText(body.subject) || DEFAULT_EMAIL_SUBJECT
  const message = normalizeMultilineText(body.message) || DEFAULT_EMAIL_MESSAGE

  const workerRequest = new Request('https://email-service.internal/send', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      to,
      subject,
      text: message,
      replyTo: GATELET_HELLO_EMAIL,
    }),
  })

  const workerResponse = await context.env.EMAIL_SERVICE.fetch(workerRequest)
  const payload = (await workerResponse.json()) as EmailWorkerResponsePayload

  if (!workerResponse.ok || !payload.ok) {
    return errorResponse(
      workerResponse.status,
      payload.ok ? 'email_send_failed' : payload.error,
      payload.ok ? 'Email send failed.' : payload.message,
    )
  }

  return Response.json({
    ok: true,
    email: {
      to,
      from: GATELET_HELLO_EMAIL,
      subject,
      messageId: payload.messageId,
    },
  })
}