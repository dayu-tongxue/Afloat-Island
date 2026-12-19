import test from "node:test";
import assert from "node:assert/strict";
import {sanitize} from "./src/settings.ts";

test("migrates the old Codex alert setting to both new alert controls",()=>{
  const disabled=sanitize({codexReminders:0});
  assert.equal(disabled.codexWaiting,0);
  assert.equal(disabled.codexReminders,0);
  assert.equal(disabled.codexEnabled,1);
  assert.equal(disabled.codexShowTitle,1);
  assert.equal("codexAutoOpen" in disabled,false);
  assert.equal(disabled.codexSound,0);
  assert.equal(sanitize({...disabled,codexWaiting:1}).codexWaiting,1);
  assert.equal(sanitize({codexEnabled:0}).codexEnabled,0);
});
