const RANDOM_SLUG_ALPHABET = 'abcdefghijkmnopqrstuvwxyz23456789'

export const RANDOM_SLUG_LENGTH = 8

/**
 * Random path for a new gate. Uses the platform CSPRNG (Math.random is
 * predictable) and rejects bytes that would bias the alphabet, so slugs cannot
 * be guessed from earlier ones.
 */
export function createRandomSlug() {
  const alphabetLength = RANDOM_SLUG_ALPHABET.length
  const unbiasedLimit = 256 - (256 % alphabetLength)
  let slug = ''

  while (slug.length < RANDOM_SLUG_LENGTH) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(RANDOM_SLUG_LENGTH * 2))

    for (const byte of bytes) {
      if (byte < unbiasedLimit && slug.length < RANDOM_SLUG_LENGTH) {
        slug += RANDOM_SLUG_ALPHABET[byte % alphabetLength]
      }
    }
  }

  return slug
}
