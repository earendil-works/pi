// What a host need not report about a plugin turned off (`src/excluded-names.ts`): a registry of an excluded plugin
// that others contribute to, and a wait for its type or registry, are about it; a name of another plugin that only
// starts with its name (`acme.polls.vote` with `acme` excluded) and every other report kind are not.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ChordError, type HostError } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { aboutExcluded } from "../src/excluded-names.ts";

/** The plugins excluded in these cases. */
const EXCLUDED = new Set([ids.plugin("pi.preferences"), ids.plugin("acme")]);

/** A wait for `waitingFor` reported as long. */
function unbound(waitingFor: string): HostError {
	return {
		kind: "unbound_long",
		waitingFor,
		error: new ChordError({ code: "unavailable", reason: "undeclared", message: "not served here" }),
		since: 0,
	};
}

describe("what a host need not report about an excluded plugin", () => {
	it("a registry of an excluded plugin others contribute to", () => {
		const undeclared = (registry: string): HostError => ({
			kind: "registry_undeclared",
			registry,
			plugins: ["chrome"],
		});
		assert.equal(aboutExcluded(undeclared("pi.preferences.views"), EXCLUDED), true);
		assert.equal(aboutExcluded(undeclared("pi.things.kinds"), EXCLUDED), false);
	});

	it("a wait for an excluded plugin's type or registry", () => {
		assert.equal(aboutExcluded(unbound("pi.preferences.declarations"), EXCLUDED), true);
		assert.equal(aboutExcluded(unbound("registry pi.preferences.views"), EXCLUDED), true);
		assert.equal(aboutExcluded(unbound("registry pi.things.kinds"), EXCLUDED), false);
	});

	it("a name of another plugin that starts with an excluded one's: acme excluded keeps acme.polls.vote", () => {
		assert.equal(aboutExcluded(unbound("acme.polls.vote"), EXCLUDED), false, "acme.polls is not acme");
		assert.equal(aboutExcluded(unbound("acme.vote"), EXCLUDED), true);
	});

	it("every other report kind", () => {
		const failed: HostError = { kind: "storage_failed", error: new Error("disk") };
		assert.equal(aboutExcluded(failed, EXCLUDED), false);
	});
});
