// Test worker that never answers: simulates a pathological replay that spins forever.
declare const self: { onmessage: ((e: MessageEvent) => void) | null };
self.onmessage = () => {
  for (;;) {
    /* spin */
  }
};
export {};
