// The plugins view of a server that applies nothing (`src/idle-plugins-view.ts`): no marks, no plugins, no record,
// nothing owed, a change refused; the failures a runner reports show.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { idlePluginsView } from "../src/idle-plugins-view.ts";
import { PluginFailures } from "../src/plugin-failures.ts";
import { recording } from "./observer.ts";

describe("an idle plugins view", () => {
	it("shows nothing but the failures a runner reports", async () => {
		const failures = new PluginFailures();
		const view = idlePluginsView(failures);
		assert.deepEqual((await view.marks(recording(), context))?.value, {
			dirty: [],
			install: [],
			restart: [],
			set: false,
			base: [],
		});
		assert.deepEqual((await view.discovery(recording(), context))?.value, { plugins: [], problems: [] });
		assert.equal((await view.lastApply(recording(), context))?.value, null);
		assert.deepEqual((await view.owed(recording(), context))?.value, { plugins: {}, repositories: [] });
		const publish = () => assert.fail("nothing publishes");
		await assert.rejects(view.change({ kind: "source", sources: [], publish }, context), /changes no plugin/);
		const observer = recording();
		await view.failures(observer, context);
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 1, report: { failed: [] } });
		assert.deepEqual(observer.values, [[{ host: { kind: "session", session: "s1" }, failed: [] }]]);
	});
});
