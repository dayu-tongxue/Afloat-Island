/** Advance until a capture-safe frame, then resume from the held frame. */
export function captureClock(start: number) {
  let heldAt: number | undefined;
  let paused = 0;
  let lastSafe = 0;
  return (now: number, fits?: (elapsed: number) => boolean) => {
    if (!fits && heldAt !== undefined) {
      paused += Math.max(0, now - start - paused - heldAt);
      heldAt = undefined;
    }
    const elapsed = Math.max(0, now - start - paused);
    if (!fits) return elapsed;
    if (heldAt === undefined && !fits(elapsed)) {
      let low = lastSafe, high = elapsed;
      for (let i = 0; i < 10; i++) {
        const middle = (low + high) / 2;
        if (fits(middle)) low = middle;
        else high = middle;
      }
      heldAt = low;
    }
    lastSafe = heldAt ?? elapsed;
    return lastSafe;
  };
}
