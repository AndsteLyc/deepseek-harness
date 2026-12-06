/*! @license dsh-codex-effort-slider
 * MIT License
 *
 * Copyright (c) 2026 dsh-codex-effort-slider contributors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
/** Position, stardust and release motion for the reasoning-effort slider. */
// Adapted from dsh-codex-effort-slider (MIT), copyright (c) 2026 dsh-codex-effort-slider contributors.
// https://github.com/Microqian2th/dsh-codex-effort-slider/commit/83006a54c4ed401f9c9c8b905fea2794d7a79bed

const energyStart = 1 / 3
const energyPeak = 2 / 3
const starCount = 22
const goldenRatio = 0.6180339887498949

function clamp01(value: number): number {
  return Math.max(0, Math.min(value, 1))
}

/**
 * Normalize the native range's coordinates to the thumb's usable travel.
 * @param value - continuous range value.
 * @param max - last stop index.
 * @returns position from 0 to 1.
 */
export function effortProgress(value: number, max: number): number {
  return max > 0 ? clamp01(value / max) : 0
}

/**
 * Choose the closest stop to the position displayed during a drag.
 * @param progress - normalized position.
 * @param max - last stop index.
 * @returns stop index, or 0 for an empty range.
 */
export function effortStop(progress: number, max: number): number {
  return Math.round(clamp01(progress) * Math.max(max, 0))
}

function starHash(index: number, salt: number): number {
  const value = (index + 1) * salt * 2654435761 % 4294967296
  return ((value >>> 8) % 1000) / 1000
}

function buildStars() {
  const indices = Array.from({ length: starCount }, (_, index) => index)
  const seeds = indices.map(rank => ({ rank, phase: (rank + 1) * goldenRatio % 1, height: 0 }))
  const byPhase = seeds.slice().sort((a, b) => a.phase - b.phase)
  // Separate height from phase and keep neighboring phases at least three height slots apart.
  let slots = indices.map(index => index * 5 % starCount)
  for (let salt = 71; salt < 4000; salt++) {
    const candidate = indices.slice().sort((a, b) => starHash(a, salt) - starHash(b, salt) || a - b)
    if (candidate.every((slot, rank) => Math.abs(slot - (candidate[rank - 1] ?? -3)) >= 3)) {
      slots = candidate
      break
    }
  }
  byPhase.forEach((star, rank) => {
    const slot = slots[rank] ?? rank * 5 % starCount
    star.height = 8 + slot / (starCount - 1) * 84
  })
  return seeds.map(({ rank, height, phase }) => ({
    rank,
    height,
    phase: (phase + starHash(rank, 53) * 0.03) % 1,
    duration: 2 * (1 - 0.08 + 2 * 0.08 * starHash(rank, 29)),
    brightness: 0.5 + 0.5 * starHash(rank, 61),
  }))
}

const stars = buildStars()

/**
 * Calculate the two palette segments, energy and star field at a slider position.
 * @param progress - normalized thumb position.
 * @param max - last stop index.
 * @returns opacity, tint and playback parameters for the fill and stars.
 */
export function effortAppearance(progress: number, max: number) {
  const energy = clamp01((progress - energyStart) / (1 - energyStart))
  const violet = clamp01((progress - energyStart) / (energyPeak - energyStart))
  const depth = clamp01((progress - energyPeak) / (1 - energyPeak))
  const anchor = max > 1 ? 1 / max : 0
  const starProgress = clamp01((progress - anchor) / (1 - anchor))
  const glow = 0.45 + 0.55 * starProgress
  return {
    energy,
    violet,
    depth,
    // Preserve the upstream high rate and give the last part of the track extra acceleration.
    rate: Math.min(2, Math.max(0.55, 3 * progress - 1)) + 0.25 * depth ** 3,
    starOpacity: 0.6 + 0.4 * energy,
    stars: stars.map(star => ({
      ...star,
      scale: star.brightness * glow,
      opacity: clamp01((starProgress - star.rank / starCount) / 0.22) * (0.7 + 0.3 * star.brightness),
    })),
  }
}

/** Normalized position and velocity of a thumb settling at its release stop. */
export interface EffortSnap {
  position: number
  velocity: number
  target: number
}

function clampMagnitude(value: number, limit: number): number {
  return Math.max(-limit, Math.min(value, limit))
}

/**
 * Advance the release motion by one frame using a braking-limited target velocity.
 * @param motion - current normalized position, velocity and fixed stop position.
 * @param elapsed - seconds since the preceding frame.
 * @returns the next motion state, or null when the exact target is reached.
 */
export function advanceEffortSnap(motion: EffortSnap, elapsed: number): EffortSnap | null {
  const dt = Math.min(0.05, Math.max(0.001, elapsed))
  const error = motion.target - motion.position
  const distance = Math.abs(error)
  const desired = Math.sign(error) * Math.min(20 * distance, Math.sqrt(2 * 120 * distance), 6)
  const acceleration = clampMagnitude(40 * (desired - motion.velocity), 240)
  const velocity = clampMagnitude(motion.velocity + acceleration * dt, 6)
  const displacement = velocity * dt
  const position = clamp01(motion.position + displacement)
  if ((error !== 0 && Math.abs(displacement) >= distance)
    || (Math.abs(motion.target - position) < 0.0015 && Math.abs(velocity) < 0.02)) return null
  return { ...motion, position, velocity }
}
