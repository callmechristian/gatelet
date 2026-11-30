import { describe, expect, it, vi } from 'vitest'

import { createRandomSlug, RANDOM_SLUG_LENGTH } from '../../lib/slug'
import { validateSlug } from '../../lib/gates'

describe('createRandomSlug', () => {
  it('returns an 8 character slug that passes slug validation unchanged', () => {
    for (let index = 0; index < 50; index += 1) {
      const slug = createRandomSlug()

      expect(slug).toHaveLength(RANDOM_SLUG_LENGTH)
      expect(RANDOM_SLUG_LENGTH).toBe(8)
      expect(slug).toMatch(/^[a-km-z2-9]+$/)
      expect(validateSlug(slug)).toEqual({ ok: true, slug })
    }
  })

  it('draws from the crypto random source and never from Math.random', () => {
    const randomSpy = vi.spyOn(Math, 'random')
    const cryptoSpy = vi.spyOn(globalThis.crypto, 'getRandomValues')

    createRandomSlug()

    expect(cryptoSpy).toHaveBeenCalled()
    expect(randomSpy).not.toHaveBeenCalled()

    randomSpy.mockRestore()
    cryptoSpy.mockRestore()
  })

  it('rejects biased bytes so the alphabet stays uniform', () => {
    // 33 characters, so bytes 231..255 would favour the first characters.
    const fill = (values: number[], rest: number) => (array: Uint8Array) => {
      array.fill(rest)
      values.forEach((value, index) => {
        array[index] = value
      })
      return array
    }
    const cryptoSpy = vi
      .spyOn(globalThis.crypto, 'getRandomValues')
      .mockImplementationOnce(fill([0, 1, 32, 33, 231, 250], 255) as never)
      .mockImplementationOnce(fill([], 2) as never)

    expect(createRandomSlug()).toBe('ab9acccc')

    cryptoSpy.mockRestore()
  })
})
