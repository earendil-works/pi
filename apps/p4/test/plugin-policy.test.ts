// The admin's plugins section (`src/plugin-policy.ts`, overall design §6 "The admin's"): the section is closed, so a
// key it doesn't take (the Pi's own `on`, `off`, `updateChecks`, a typo) is a schema error that refuses the start; each
// `allowSources` entry is one tagged pattern; every pointer that carries a hint is one the section refuses.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/p4/v1";
import { ADMIN_PLUGINS_HINTS, AdminPluginsSection } from "../src/plugin-policy.ts";

describe("AdminPluginsSection", () => {
	it("takes every field of Acme's section", () => {
		const acme = {
			ownFolder: false,
			sources: ["/opt/acme/pi-plugins", "npm:@acme/tools@2.1.0"],
			allowSources: [{ npm: "@acme/*" }, { git: "github.com/acme/*" }, { folder: "/opt/acme" }],
			required: ["acme.tools"],
			deny: ["pi.ssh"],
		};
		assert.equal(checkValue(AdminPluginsSection, acme), undefined);
		assert.equal(checkValue(AdminPluginsSection, {}), undefined);
	});

	it("refuses a key it doesn't take", () => {
		assert.notEqual(checkValue(AdminPluginsSection, { deny: [], denied: [] }), undefined);
	});

	it("takes an allowSources entry only as one tagged pattern", () => {
		assert.equal(checkValue(AdminPluginsSection, { allowSources: [] }), undefined);
		for (const entry of ["@acme/*", { npm: "@acme/*", git: "github.com/acme/*" }, { url: "https://acme" }, {}]) {
			assert.notEqual(checkValue(AdminPluginsSection, { allowSources: [entry] }), undefined, JSON.stringify(entry));
		}
	});

	it("refuses every key that carries a hint", () => {
		assert.deepEqual([...ADMIN_PLUGINS_HINTS.keys()], ["/plugins/on", "/plugins/off", "/plugins/updateChecks"]);
		for (const pointer of ADMIN_PLUGINS_HINTS.keys()) {
			const key = pointer.slice("/plugins/".length);
			assert.notEqual(checkValue(AdminPluginsSection, { [key]: key === "updateChecks" ? false : [] }), undefined);
		}
	});
});
