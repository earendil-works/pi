// The process-Chromium test's plain script for a Chromium that exits before it answers on DevTools
// (`test/browser.test.ts` runs it with plain Node and `silent-chromium.sh exits` as CHROMIUM_BIN): the page's start
// fails once that process exited, not waiting on for a port it never writes, and its profile is removed.

import assert from "node:assert/strict";
import { Browser } from "@earendil-works/pi-roam/v1/testing";

await assert.rejects(Browser.start(), /Chromium exited before it answered on DevTools/);
console.log("a start whose Chromium exited: failed");
