// `pi.json`'s layers as the policy compile takes them (`policy-inputs.ts`): each layer's read tagged into a layer
// input (read, absent, unreadable with what the config held, unreadable with nothing held), the file's matchers
// tagged, and what the compile makes of them: a held layer still restricts, a layer with nothing held blocks every
// restrictable kind, a URL the file's pattern passes but no URL parse takes blocks its kind.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
// `/v1` first: the things layer's modules import it, and it re-exports them (`messages.ts`, import order).
import "@earendil-works/pi-roam/v1";
import type { KindName } from "@earendil-works/pi-roam/v1";
import type { LayerRead } from "@earendil-works/pi-roam/v1/server";
import type { AdminPiConfig, PiConfig } from "../../src/config/pi-config.ts";
import type { KindFacts } from "../../src/things/kind-facts.ts";
import { compilePolicy } from "../../src/things/policy-compile.ts";
import { adminInputOf, piInputOf } from "../../src/things/policy-inputs.ts";

const SERVER: KindFacts = {
	kind: "pi.test.server" as KindName,
	level: "thing",
	implements: "",
	restrict: "runs",
	seeded: false,
	values: undefined,
	withholds: undefined,
};

const SOURCE = { kind: "file", path: "/etc/pi/pi.json" } as const;

const read = (value: AdminPiConfig): LayerRead<AdminPiConfig> => ({
	kind: "read",
	value,
	sources: [{ source: SOURCE, value, kept: false }],
});

const ALLOW_DOCS: AdminPiConfig = {
	kinds: {
		"pi.test.server": { allow: [{ url: "https://docs.acme.test/" }], deny: [{ command: "rm", args: ["-rf"] }] },
	},
};

describe("a layer's read", () => {
	it("takes a read layer's restrictions, each matcher tagged by its form", () => {
		const { input, state } = adminInputOf(read(ALLOW_DOCS));
		assert.equal(state, "read");
		assert.equal(input.unreadable, undefined);
		assert.deepEqual(input.kinds["pi.test.server"], {
			allow: [{ kind: "url", url: "https://docs.acme.test/" }],
			deny: [{ kind: "command", command: "rm", args: ["-rf"] }],
		});
	});

	it("takes an absent layer as one with no entries", () => {
		const { input, state } = adminInputOf({ kind: "absent" });
		assert.equal(state, "absent");
		assert.deepEqual(input.kinds, {});
		assert.equal(input.unreadable, undefined);
	});

	it("takes what the config held for an unreadable layer, reported as held", () => {
		const { input, state } = adminInputOf({
			kind: "unreadable",
			problems: [],
			held: { value: ALLOW_DOCS, sources: [] },
		});
		assert.equal(state, "held");
		const compiled = compilePolicy([input], { generation: 2, home: "/", unrestrictable: new Set() });
		assert.equal(compiled.of(SERVER)?.allow.length, 1);
		assert.equal(compiled.of(SERVER)?.invalid, undefined);
	});

	it("blocks every restrictable kind while a layer can't be read and nothing is held", () => {
		const { input, state } = adminInputOf({ kind: "unreadable", problems: [] });
		assert.equal(state, "unreadable");
		const compiled = compilePolicy([input], { generation: 2, home: "/", unrestrictable: new Set() });
		assert.equal(compiled.of(SERVER)?.invalid?.by, "admin");
		assert.equal(compiled.restricts, true);
	});

	it("takes no restriction from the Pi's own file, only values and locks", () => {
		// The Pi's entry is open: a restriction in it reads as the file has it (the config read reports it).
		const pi = { kinds: { "pi.test.server": { value: { name: "x" }, make: "none" } } } as PiConfig;
		const { input } = piInputOf({ kind: "read", value: pi, sources: [{ source: SOURCE, value: pi, kept: false }] });
		assert.deepEqual(input.kinds, { "pi.test.server": { value: { name: "x" } } });
		const compiled = compilePolicy([input], { generation: 1, home: "/", unrestrictable: new Set() });
		assert.equal(compiled.of(SERVER)?.make.rule, "kind");
		assert.equal(compiled.restricts, false);
	});
});

describe("a matcher the file's pattern passes", () => {
	it("blocks its kind when no URL parse takes it, naming the entry", () => {
		const { input } = adminInputOf(read({ kinds: { "pi.test.server": { allow: [{ url: "not a url" }] } } }));
		const compiled = compilePolicy([input], { generation: 1, home: "/", unrestrictable: new Set() });
		assert.equal(compiled.of(SERVER)?.invalid?.by, "admin");
		assert.deepEqual(
			compiled.problems.map(({ layer, at }) => ({ layer, at })),
			[{ layer: "admin", at: "/kinds/pi.test.server/allow/0" }],
		);
	});
});
