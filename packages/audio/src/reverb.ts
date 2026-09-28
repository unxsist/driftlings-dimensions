/**
 * Procedurally generated stereo impulse response: sparse early reflections
 * followed by an exponentially decaying noise tail that darkens over time
 * (like a soft, furnished room / small hall).
 */
export function makeImpulse(ctx: BaseAudioContext, seconds = 4.2, rt60 = 3.4, preDelay = 0.018): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ctx.createBuffer(2, len, rate);
  const pre = Math.floor(preDelay * rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let y = 0;
    let y2 = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / rate;
      const env = Math.pow(10, (-3 * t) / rt60);
      // lowpass coefficient: bright at the start, warm/dark in the tail
      const a = 0.55 * Math.exp(-t * 1.1) + 0.06;
      const x = Math.random() * 2 - 1;
      y += a * (x - y);
      y2 += a * (y - y2);
      // slight fade-in to avoid a hard click at the head
      const fadeIn = Math.min(1, t / 0.012);
      d[i] = y2 * env * fadeIn * (1 / Math.sqrt(a));
    }
    // early reflections
    const taps = 9;
    for (let k = 0; k < taps; k++) {
      const at = pre + Math.floor((0.004 + Math.random() * 0.07) * rate);
      if (at < len) d[at] = (d[at] ?? 0) + (Math.random() < 0.5 ? -1 : 1) * (0.5 - k * 0.04) * (ch === 0 ? 1 : 0.85);
    }
  }
  return buf;
}
