// The perfect-day fanfare, made in the browser: no sound file to download or license.

let ctx: AudioContext | undefined

/** Called on every tap: phones only allow sound that starts from a tap. */
export function unlockSound() {
  if (typeof AudioContext === 'undefined') return
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

function note(type: OscillatorType, midi: number, at: number, length: number, volume: number, cutoff?: number) {
  const c = ctx!
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = type
  osc.frequency.value = hz(midi)
  if (cutoff) {
    const filter = c.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = cutoff
    osc.connect(filter).connect(gain)
  } else osc.connect(gain)
  gain.connect(c.destination)
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  osc.start(at)
  osc.stop(at + length + 0.05)
}

/** Ta-ta-taaa: G, G, then a held C major chord with a bell on top. */
export function playFanfare() {
  unlockSound()
  if (!ctx) return
  const t = ctx.currentTime + 0.05
  note('sawtooth', 67, t, 0.18, 0.18, 2200)
  note('sawtooth', 67, t + 0.2, 0.12, 0.18, 2200)
  note('sawtooth', 72, t + 0.34, 0.9, 0.18, 2200)
  for (const m of [60, 64, 67]) note('sawtooth', m, t + 0.34, 1, 0.08, 1600)
  note('sine', 84, t + 0.34, 1.2, 0.12)
  note('sine', 96, t + 0.34, 0.7, 0.04)
}
