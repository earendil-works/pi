// This device's mode (`local-mode.ts`): on Node without a daemon, Node with the daemon's `listFiles` with one, wholly
// through the daemon under `PI_ROAM_LOCAL_PI_ENV=1`; the flag without a daemon throws, saying how to get one, and only
// `1` sets it.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { localMode } from "../local-mode.ts";

const DAEMON = "/opt/pi-env/pi-env";

const before = process.env.PI_ROAM_LOCAL_PI_ENV;

afterEach(() => {
	if (before === undefined) delete process.env.PI_ROAM_LOCAL_PI_ENV;
	else process.env.PI_ROAM_LOCAL_PI_ENV = before;
});

describe("This device's mode", () => {
	it("is Node without a daemon, Node with the daemon's listing with one", () => {
		delete process.env.PI_ROAM_LOCAL_PI_ENV;
		assert.deepEqual(localMode(undefined), { kind: "node" });
		assert.deepEqual(localMode(DAEMON), { kind: "listing", daemon: DAEMON });
	});

	it("is wholly the daemon under PI_ROAM_LOCAL_PI_ENV=1, and only for 1", () => {
		process.env.PI_ROAM_LOCAL_PI_ENV = "1";
		assert.deepEqual(localMode(DAEMON), { kind: "pi-env", daemon: DAEMON });
		process.env.PI_ROAM_LOCAL_PI_ENV = "true";
		assert.deepEqual(localMode(DAEMON), { kind: "listing", daemon: DAEMON });
	});

	it("throws under the flag without a daemon, saying how to get one", () => {
		process.env.PI_ROAM_LOCAL_PI_ENV = "1";
		assert.throws(
			() => localMode(undefined),
			/PI_ROAM_PI_ENV_DAEMONS.*npm run build:daemon/,
			"the flag without a daemon throws",
		);
	});
});
