export function createMusicWake() {
  let playing = false;
  let deadline = 0;
  function cancel() { deadline = 0; }
  function update(active: boolean | undefined, now: number, suppressed: boolean) {
    if (active !== undefined) {
      if (active && !playing) deadline = now + 5000;
      playing = active;
    }
    if (suppressed || !playing || now >= deadline) cancel();
    return active === true && deadline > now;
  }
  return { update, cancel };
}

export function musicOverThinking(sources: readonly string[], formalNotice: boolean, opening: boolean) {
  return opening && !formalNotice && sources[0] === "ai" && sources[1] === "music";
}
