export const GATELET_PRIMARY_DOMAIN = 'gatelet.app'
export const GATELET_CANONICAL_ORIGIN = `https://${GATELET_PRIMARY_DOMAIN}`
export const GATELET_HELLO_EMAIL = `hello@${GATELET_PRIMARY_DOMAIN}`
export const GATELET_ABUSE_EMAIL = `abuse@${GATELET_PRIMARY_DOMAIN}`
export const GATELET_SUPPORT_EMAIL = `support@${GATELET_PRIMARY_DOMAIN}`
export const GATELET_NO_REPLY_EMAIL = `noreply@${GATELET_PRIMARY_DOMAIN}`

export type EmailWorkerSendPayload = {
  to: string
  subject: string
  text: string
  html?: string
  replyTo?: string
}

export type EmailWorkerSuccessPayload = {
  ok: true
  messageId: string
}

export type EmailWorkerErrorPayload = {
  ok: false
  error: string
  message: string
}

export type EmailWorkerResponsePayload = EmailWorkerSuccessPayload | EmailWorkerErrorPayload

export type AdminEmailTestRequest = {
  to?: unknown
  subject?: unknown
  message?: unknown
}

export function isValidEmailAddress(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

export function normalizeSingleLineText(value: unknown) {
  return typeof value === 'string' ? value.trim().replace(/[\r\n]+/g, ' ') : ''
}

export function normalizeMultilineText(value: unknown) {
  if (typeof value !== 'string') {
    return ''
  }

  return value.replace(/\r\n?/g, '\n').trim()
}