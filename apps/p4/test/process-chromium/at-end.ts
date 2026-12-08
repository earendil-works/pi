// The first import of `start-at-end.ts` (a process-Chromium test file): a root `after` hook registered before the
// driver's (`/v1/testing`, imported after this module), so it runs just before the file's end, as a case that timed out
// and goes on may still ask for a page then.

import { after } from "node:test";

/** What runs in the hook, if anything. */
let action: (() => void) | undefined;

/** Runs `run` in the root `after` hook registered before the driver's: just before the file's end. */
export function justBeforeFileEnd(run: () => void): void {
	action = run;
}

after(() => action?.());
