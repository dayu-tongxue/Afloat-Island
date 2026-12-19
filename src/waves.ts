import { smooth } from "./visual.ts";

export function waves(age: number, audio: number, reduced: boolean) {
  const newest = Math.floor(age / 2200) * 2200;
  return (reduced ? [newest] : [newest - 2200, newest]).flatMap(start => {
    const t = (age - start) / 3400;
    if (start < 0 || t < 0 || t >= 1) return [];
    const envelope = smooth(t / .3) * smooth((1 - t) / .48);
    const x = .86 - .77 * t;
    return [{ x, left: Math.max(0, x - .36), right: Math.min(1, x + .27),
      amplitude: (.5 + .5 * audio) * envelope, envelope }];
  });
}

type Point = readonly [number, number];

export function drawWaves(ctx: CanvasRenderingContext2D, width: number, height: number,
  points: Point[], age: number, audio: number, reduced: boolean, settings: {
    audioGlowHeight: number; audioGlowOuterHeight: number; audioGlowOpacity: number;
    audioGlowBrightness: number; audioGlowBlur: number; audioGlowCoreDensity: number;
  }, onlyReflection?: boolean) {
  const shape = new Path2D();
  points.forEach(([x, y], i) => i ? shape.lineTo(x, y) : shape.moveTo(x, y));
  shape.closePath();
  const outside = new Path2D();
  outside.rect(0, 0, width, ctx.canvas.height);
  outside.addPath(shape);
  const lower = points.filter(([, y]) => y >= height / 2).sort(([a], [b]) => a - b);
  const bottom = (x: number) => {
    const i = lower.findIndex(([px]) => px >= x);
    if (i < 0) return lower.at(-1)?.[1] ?? height;
    if (i === 0) return lower[0][1];
    const [a, y] = lower[i - 1], [b, z] = lower[i];
    return a === b ? Math.max(y, z) : y + (z - y) * (x - a) / (b - a);
  };
  const blur = settings.audioGlowBlur;
  const softness = smooth((blur - 48) / 48);
  const opacity = settings.audioGlowOpacity / 100;
  const tone = .2 + settings.audioGlowBrightness / 100;
  for (const wave of waves(age, audio, reduced)) {
    const x = wave.x * width, left = wave.left * width, right = wave.right * width;
    for (const reflection of onlyReflection === undefined ? [true, false] : [onlyReflection]) {
      const sign = reflection ? 1 : -1;
      const cap = reflection ? settings.audioGlowOuterHeight : Math.min(settings.audioGlowHeight, height * .45);
      const crest = cap * wave.amplitude;
      if (crest < .1 || opacity === 0) continue;
      const alpha = Math.min(1, (.52 + audio * .48) * wave.envelope * opacity);
      const base = bottom(x);
      ctx.save();
      if (onlyReflection === undefined) ctx.clip(reflection ? outside : shape, "evenodd");
      ctx.filter = "brightness(" + tone + ")";
      if (!reflection && softness > 0) {
        const radius = Math.hypot(Math.max(x, width - x), height);
        const halo = ctx.createRadialGradient(x, base, 0, x, base, radius);
        for (let i = 0; i <= 12; i++) {
          const t = i / 12;
          halo.addColorStop(t, white(alpha * softness * .14 * Math.exp(-.5 * (t * radius / (blur * .5)) ** 2)));
        }
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, width, height);
      }
      const gradient = ctx.createLinearGradient(0, base, 0, base + sign * crest);
      const density = reflection ? 0 : settings.audioGlowCoreDensity / 200;
      const strength = alpha * (reflection ? .66 : 1);
      gradient.addColorStop(0, white(Math.min(1, strength * (1 + density * .55)), 188));
      gradient.addColorStop(.4, white(Math.min(1, strength * (.58 + density * .65)), 138));
      gradient.addColorStop(.65, white(strength * .32, 107));
      gradient.addColorStop(1, white(0, 107));
      const feather = Math.min(blur, crest / 3, 24);
      const halo = !reflection && blur > 0 && softness < 1
        ? " drop-shadow(0 0 " + Math.min(96, blur) + "px " + white(.65 * (1 - softness), 210) + ")" : "";
      ctx.filter += (feather >= .3 ? " blur(" + feather + "px)" : "") + halo;
      ctx.fillStyle = gradient;
      const path = new Path2D();
      path.moveTo(left, bottom(left));
      for (const [start, end, c1, c2, rising] of [
        [left, x, .62, .55, 1], [x, right, .37, .57, 0],
      ]) {
        for (let i = 1; i <= 32; i++) {
          const t = i / 32, u = 1 - t;
          const px = start + (end - start) * (3 * u * u * t * c1 + 3 * u * t * t * c2 + t ** 3);
          const envelope = t * t * (3 - 2 * t);
          path.lineTo(px, bottom(px) + sign * crest * (rising ? envelope : 1 - envelope));
        }
      }
      const pad = feather * 3;
      for (let i = 32; i >= 0; i--) {
        const px = left + (right - left) * i / 32;
        path.lineTo(px, bottom(px) - sign * pad);
      }
      path.closePath();
      ctx.fill(path);
      ctx.restore();
    }
  }
}

function white(alpha: number, tone = 210) {
  return "rgba(" + tone + "," + tone + "," + tone + "," + alpha + ")";
}

