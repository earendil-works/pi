// Pi's session defaults from the Pi's own `pi.json` across a reload of the sessions plugin (a real edit and apply,
// `kindE2E`): a field pushed before the reload, then changed by a person, stands after it (its record outlasts the
// reload, so the new registration's step pushes nothing again), and a field the file adds after the reload is pushed
// through the new registration's hooks.
// roam-test: heavy (applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { harnessBuiltIns } from "../../../test/support.ts";
import { kindE2E } from "../../../test/things/kind-e2e.ts";
import { valueHooksOf } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";

/**
 * The guard of a case whose work is builds: its reload builds and applies the sessions plugin (about a minute under the
 * gates' load, as backup's reload case measures). A hang still fails it.
 */
const BUILDS = { timeout: 600_000 };

describe("Pi's session defaults from the files, across a reload of the sessions plugin", () => {
	it("keep a person's change of a pushed field, and push a field the file adds after the reload", BUILDS, async () => {
		const e = await kindE2E(["sessions"], context, [], { leaveOut: harnessBuiltIns(), bases: "installed" });
		try {
			const { t } = e;
			const one = await t.host.get(OneThing, { kind: SessionDefaultsKind.name }, context);
			const defaults = ids.thing(
				await until(one.thing, (id) => id !== "", within("Pi's session defaults", context)),
			);
			one.release();
			/** Pi's defaults as stored, read through the hooks registered now. */
			const stored = async () =>
				(await (await valueHooksOf(t.host, SessionDefaultsKind.name)).read(defaults)) as {
					readonly shared: boolean;
					readonly location: unknown;
				};
			/** Writes the Pi's own `pi.json` with session defaults `value`. */
			const file = (value: object) =>
				writeFile(
					join(t.dataDir, "pi.json"),
					JSON.stringify({ kinds: { [SessionDefaultsKind.name]: { value } } }),
					{
						mode: 0o600,
					},
				);
			await file({ shared: false });
			await eventually(stored, (now) => !now.shared);
			// A person turns it back on.
			await (await valueHooksOf(t.host, SessionDefaultsKind.name)).apply(defaults, { shared: true });
			await e.reload("sessions");
			const device = { thing: "pi.environments.this-device" };
			await file({ shared: false, location: { kind: "scratch", machine: device } });
			await eventually(stored, (now) => (now.location as { kind?: string } | null)?.kind === "scratch");
			assert.equal((await stored()).shared, true, "the person's change stands: nothing pushed again");
			assert.deepEqual(t.errors, []);
		} finally {
			await e.close();
		}
	});
});
