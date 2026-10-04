// The trailer's virtual clock, injected into the page before any of its scripts run (Playwright's
// addInitScript). While the page loads, time runs as usual. `__clock.freeze()` stops it: from then
// on performance.now, Date.now, requestAnimationFrame, setTimeout and setInterval only move when
// `__clock.step(ms)` says so, so every output frame is exactly 1/60 s of game (sim ticks, mixers,
// shader time, critters, timers), however long the machine takes to draw it.
(() => {
  const realPerfNow = performance.now.bind(performance);
  const realDateNow = Date.now;
  const realRaf = window.requestAnimationFrame.bind(window);
  const realCaf = window.cancelAnimationFrame.bind(window);
  const realSetTimeout = window.setTimeout.bind(window);
  const realClearTimeout = window.clearTimeout.bind(window);
  const realSetInterval = window.setInterval.bind(window);
  const realClearInterval = window.clearInterval.bind(window);

  let frozen = false;
  /** Virtual performance.now (ms), once frozen. */
  let vnow = 0;
  /** Date.now minus performance.now at freeze time. */
  let dateOffset = 0;
  let nextId = 1e9;
  /** rAF callbacks waiting for the next step: id → fn. */
  let rafQueue = new Map();
  /** Virtual timers: id → { at, fn, args, every }. */
  const timers = new Map();

  performance.now = () => (frozen ? vnow : realPerfNow());
  Date.now = () => (frozen ? Math.floor(vnow + dateOffset) : realDateNow());

  window.requestAnimationFrame = (fn) => {
    if (frozen) {
      const id = nextId++;
      rafQueue.set(id, fn);
      return id;
    }
    // Asked for while running: if the clock freezes before it fires, it waits for a step instead.
    const id = nextId++;
    const nid = realRaf((ts) => {
      liveRaf.delete(id);
      if (frozen) rafQueue.set(id, fn);
      else fn(ts);
    });
    liveRaf.set(id, nid);
    return id;
  };
  const liveRaf = new Map();
  window.cancelAnimationFrame = (id) => {
    if (rafQueue.delete(id)) return;
    const nid = liveRaf.get(id);
    if (nid !== undefined) {
      realCaf(nid);
      liveRaf.delete(id);
    }
  };

  window.setTimeout = (fn, ms = 0, ...args) => {
    if (!frozen) return realSetTimeout(fn, ms, ...args);
    const id = nextId++;
    timers.set(id, { at: vnow + Math.max(0, Number(ms) || 0), fn, args, every: 0 });
    return id;
  };
  window.setInterval = (fn, ms = 0, ...args) => {
    if (!frozen) return realSetInterval(fn, ms, ...args);
    const id = nextId++;
    const every = Math.max(1, Number(ms) || 0);
    timers.set(id, { at: vnow + every, fn, args, every });
    return id;
  };
  window.clearTimeout = (id) => {
    if (!timers.delete(id)) realClearTimeout(id);
  };
  window.clearInterval = (id) => {
    if (!timers.delete(id)) realClearInterval(id);
  };

  const run = (fn, args) => {
    try {
      if (typeof fn === "function") fn(...(args ?? []));
    } catch (e) {
      console.error("[clock] callback threw:", e && e.stack ? e.stack : e);
    }
  };

  /** Fire every virtual timer due by `until`, in time order. */
  const fireTimers = (until) => {
    for (let guard = 0; guard < 10000; guard++) {
      let best = null;
      for (const [id, t] of timers) if (t.at <= until && (!best || t.at < best[1].at)) best = [id, t];
      if (!best) return;
      const [id, t] = best;
      if (t.every) t.at += t.every;
      else timers.delete(id);
      run(t.fn, t.args);
    }
  };

  /** CSS and Web Animations advance with the clock too (their own timeline is held still by the driver). */
  const advanceAnimations = (ms) => {
    for (const a of document.getAnimations()) {
      if (a.playState !== "running") continue;
      try {
        a.currentTime = (Number(a.currentTime) || 0) + ms * (a.playbackRate || 1);
      } catch {
        /* finished or detached */
      }
    }
  };

  window.__clock = {
    get frozen() {
      return frozen;
    },
    get now() {
      return frozen ? vnow : realPerfNow();
    },
    freeze() {
      if (frozen) return vnow;
      vnow = realPerfNow();
      dateOffset = realDateNow() - vnow;
      frozen = true;
      return vnow;
    },
    /**
     * One frame: time moves on `ms`, due timers fire, every waiting rAF callback runs (the game
     * renders), CSS animations move on. Resolves once the GPU has finished the frame.
     */
    async step(ms = 1000 / 60, opts = {}) {
      if (!frozen) this.freeze();
      // A frame the page asked for while time still ran may not have come round yet: wait for it,
      // so this step draws (it lands in the queue, as the clock is frozen).
      for (let k = 0; k < 4 && rafQueue.size === 0 && liveRaf.size > 0; k++) await new Promise((r) => realRaf(() => r()));
      vnow += ms;
      fireTimers(vnow);
      const q = rafQueue;
      rafQueue = new Map();
      for (const fn of q.values()) run(fn, [vnow]);
      this.drawn = q.size;
      if (opts.animations !== false) advanceAnimations(ms);
      // Microtasks the frame started (promises) settle before the picture is taken.
      await Promise.resolve();
      const dev = window.__gpuDevice;
      if (dev && opts.gpu !== false) await dev.queue.onSubmittedWorkDone();
      return vnow;
    },
    /** How many rAF callbacks wait (0 means nothing will draw on the next step). */
    get waiting() {
      return rafQueue.size;
    },
    realSetTimeout,
  };

  // Keep hold of the WebGPU device, so a step can wait for the GPU to finish its frame.
  if (typeof GPUAdapter !== "undefined") {
    const req = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...a) {
      const d = await req.apply(this, a);
      window.__gpuDevice = d;
      return d;
    };
  }
})();
