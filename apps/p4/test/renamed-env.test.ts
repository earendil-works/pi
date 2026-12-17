// The old names of the environment variables people set (`src/renamed-env.ts`): each one set gives a warning line
// naming the variable that took its place, in a fixed order, whatever its value (never read); none set, none. (At a
// server's start: `command.test.ts`.)

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renamedEnvWarnings } from "../src/renamed-env.ts";

describe("an old environment variable's name", () => {
	it("set gives a line naming the new one, never reading its value", () => {
		const env: NodeJS.ProcessEnv = { P4_PI_ENV_DAEMONS: "", PI_ROAM_MODEL_CATALOG: "http://127.0.0.1:1", PATH: "/" };
		Object.defineProperty(env, "P4_RADIUS_GATEWAY", {
			enumerable: true,
			get: () => assert.fail("the value is read"),
		});
		assert.deepEqual(renamedEnvWarnings(env), [
			"pi-roam: P4_RADIUS_GATEWAY is no longer read; set PI_ROAM_RADIUS_GATEWAY",
			"pi-roam: P4_PI_ENV_DAEMONS is no longer read; set PI_ROAM_PI_ENV_DAEMONS",
		]);
	});

	it("gives nothing when none is set", () => {
		assert.deepEqual(renamedEnvWarnings({ PI_ROAM_RADIUS_SHELL: "https://shell.example", PATH: "/" }), []);
	});
});
