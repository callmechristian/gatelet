type HealthPayload = {
  ok: true
  service: 'gatelet'
  stage: 'phase-1-scaffold'
  timestamp: string
}

export function onRequestGet() {
  const payload: HealthPayload = {
    ok: true,
    service: 'gatelet',
    stage: 'phase-1-scaffold',
    timestamp: new Date().toISOString(),
  }

  return Response.json(payload)
}