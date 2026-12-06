import { describe, expect, it } from 'bun:test'
import { computeSquareCrop, cropAvatarToSquare } from './crop-avatar'

describe('computeSquareCrop', () => {
  it('centers a landscape image horizontally and caps at maxSize', () => {
    expect(computeSquareCrop(1200, 600)).toEqual({
      sx: 300,
      sy: 0,
      sSize: 600,
      targetSize: 256,
    })
  })

  it('centers a portrait image vertically and caps at maxSize', () => {
    expect(computeSquareCrop(400, 900)).toEqual({
      sx: 0,
      sy: 250,
      sSize: 400,
      targetSize: 256,
    })
  })

  it('does not upscale images smaller than maxSize', () => {
    expect(computeSquareCrop(120, 80)).toEqual({
      sx: 20,
      sy: 0,
      sSize: 80,
      targetSize: 80,
    })
  })

  it('handles an already square image', () => {
    expect(computeSquareCrop(256, 256)).toEqual({
      sx: 0,
      sy: 0,
      sSize: 256,
      targetSize: 256,
    })
  })
})

describe('cropAvatarToSquare', () => {
  it('falls back to the original file when canvas/createImageBitmap are unavailable', async () => {
    const file = new File(['raw'], 'avatar.png', { type: 'image/png' })
    const result = await cropAvatarToSquare(file)
    expect(result).toBe(file)
  })
})
