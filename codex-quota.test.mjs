import assert from "node:assert/strict";
import test from "node:test";
import {quotaDisplay} from "./src/quotaDisplay.ts";

test("quota shows remaining percentage and retains it while waiting to refresh",()=>{
  assert.deepEqual(quotaDisplay({usedPercent:65,resetsAt:2000},1900000),{remaining:35,used:65,expired:false});
  assert.deepEqual(quotaDisplay({usedPercent:80,resetsAt:2000},2000000),{remaining:20,used:80,expired:true});
  assert.deepEqual(quotaDisplay({usedPercent:100,resetsAt:null},2500000),{remaining:0,used:100,expired:false});
});

