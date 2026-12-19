import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { glassLayers, hiddenGlassLayers, glassLayerAvailability } from "./src/glassLayers.ts";

test("all glass layers can be isolated and unknown IDs are ignored", () => {
  assert.equal(new Set(glassLayers).size, 12);
  assert.deepEqual(hiddenGlassLayers(["unknown", "rim-bottom", "rim-bottom"]), ["rim-bottom"]);
  assert.deepEqual(hiddenGlassLayers(null), []);
  const css = readFileSync(new URL("./src/style.css", import.meta.url), "utf8");
  for (const id of glassLayers) assert.ok(css.includes(`[data-hidden-glass~="${id}"]`), id);
});

test("rim stays available with shadow off, and no refraction or blur disables backdrop", () => {
  const availability = glassLayerAvailability({
    classicMode:2, liquidFinishEnabled:1, liquidHighlightStrength:100,
    shadowOpacity:0, glassHighlightOpacity:50, liquidRefractionStrength:0,
    liquidBendRange:30, liquidBackgroundBlur:0,
  });
  assert.equal(availability.rim,true);
  assert.equal(availability["rim-bottom"],true);
  assert.equal(availability.shadow,false);
  assert.equal(availability.backdrop,false);
});

test("saved layers survive a reload and defaults restore all layers", async () => {
  const { sanitize, load, SETTINGS_KEY } = await import("./src/settings.ts");
  assert.deepEqual(sanitize({}).hiddenGlass, []);
  const saved = sanitize({shadowDistance: 21, hiddenGlass:["shadow","unknown","shadow","rim-bottom"]});
  const storage = new Map([[SETTINGS_KEY, JSON.stringify(saved)]]);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {configurable:true, value:{getItem:key=>storage.get(key)}});
  try {
    assert.deepEqual(load().hiddenGlass, ["rim-bottom","shadow"]);
    assert.equal(load().shadowDistance, 21);
    assert.deepEqual(sanitize(null).hiddenGlass, []);
    assert.equal(sanitize({...saved,hiddenGlass:[]}).shadowDistance, 21);
  } finally {
    if (descriptor) Object.defineProperty(globalThis,"localStorage",descriptor);
    else delete globalThis.localStorage;
  }
});
