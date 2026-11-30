// Kinds (`defineThing`, `ownTicks`): the contract a kind declares (params `{ workspace, thing }` on the server, the
// things admission; the kind's ticks as the contract's, Chord D149: a member no tick gives plain, the others given),
// its data with the defaults, the declaration checked by its types and again at run time (for JavaScript callers), and
// the tick names an admission grants, unknown ones giving nothing (R3).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type defineFacet, memberNames, method, str, ticksOf } from "@earendil-works/p3/v1";
import { defineThing, ownTicks } from "../kind.ts";
import { serveThing } from "../serve.ts";

const label = (key: string) => ({ namespace: "test", key, params: [] });

const Kind = defineThing("test.kind", {
	version: 3,
	state: { title: str(), secret: str() },
	methods: { look: method(), change: method() },
	ticks: {
		see: { label: label("see"), for: "people", gives: ["secret"] },
		edit: { label: label("edit"), gives: ["change", "export"] },
		export: { label: label("export") },
	},
	defaultGrants: { everyone: ["see"] },
	settings: ["title"],
});

describe("a kind", () => {
	it("declares a remote contract of its members and its ticks (with their labels and what they give)", () => {
		assert.equal(Kind.contract.name, "test.kind");
		assert.equal(Kind.contract.version, 3);
		const { state, methods, events } = memberNames(Kind.contract);
		assert.deepEqual([state.toSorted(), methods.toSorted(), events], [["secret", "title"], ["change", "look"], []]);
		assert.deepEqual(
			ticksOf(Kind.contract).map(({ name, label: tickLabel, gives }) => [name, tickLabel, gives]),
			[
				["edit", label("edit"), ["change", "export"]],
				["export", label("export"), []],
				["see", label("see"), ["secret"]],
			],
		);
		assert.deepEqual([...Kind.all].sort(), ["edit", "export", "see"]);
	});

	it("carries its data with the defaults: many workspaces, made by its plugin, all stacking, ticks for all", () => {
		assert.deepEqual(Kind.info, {
			name: "test.kind",
			workspaces: "many",
			makers: "plugin",
			stacking: "all",
			workspace: "no",
			ticks: [
				{ name: "see", label: label("see"), for: "people" },
				{ name: "edit", label: label("edit"), for: "all" },
				{ name: "export", label: label("export"), for: "all" },
			],
			defaultGrants: { everyone: ["see"] },
			settings: ["title"],
			settingsSchemas: { title: str() },
			ticksVersion: 1,
		});
	});

	it("refuses a tick giving what the kind lacks, a flag tick named like a member, a reserved name, a default grant for the wrong party", () => {
		const declare = (declaration: object) =>
			(defineThing as (name: string, declaration: object) => unknown)("test.bad", {
				version: 1,
				methods: { look: method() },
				...declaration,
			});
		assert.throws(
			() => declare({ ticks: { see: { label: label("see"), gives: ["peek"] } } }),
			/"peek" is no member or flag tick/,
		);
		assert.throws(() => declare({ ticks: { look: { label: label("look") } } }), /a flag tick is named like a member/);
		assert.throws(
			() => declare({ ticks: { "@open": { label: label("open") } } }),
			/names starting with @ are reserved/,
		);
		assert.throws(() => declare({ ticks: {}, settings: ["look"] }), /settings: "look" is no state member/);
		// A ticks version above 1 needs the migration of the older grants' ticks (API C6, test 9a).
		assert.throws(() => declare({ ticks: {}, ticksVersion: 2 }), /ticksVersion 2 needs migrateTicks/);
		// A tick gives members and flag ticks only, never a tick that gives of its own (decision 97).
		assert.throws(
			() =>
				declare({
					ticks: { a: { label: label("a"), gives: ["b"] }, b: { label: label("b"), gives: ["look"] } },
				}),
			/"b" is no member or flag tick/,
		);
		assert.throws(
			() =>
				declare({
					ticks: { bash: { label: label("bash"), for: "agents", gives: ["look"] } },
					defaultGrants: { everyone: ["bash"] },
				}),
			/defaultGrants.everyone: "bash" is no tick for everyone/,
		);
		assert.throws(
			() =>
				declare({
					ticks: { bash: { label: label("bash"), for: "agents", gives: ["look"] } },
					defaultGrants: { guests: ["bash"] },
				}),
			/defaultGrants.guests: "bash" is no tick for guests/,
		);
		// A member or flag tick in several ticks is fine; a member no tick gives is plain.
		const both = defineThing("test.both", {
			version: 1,
			methods: { look: method(), plain: method() },
			ticks: {
				a: { label: label("a"), gives: ["look", "f"] },
				b: { label: label("b"), gives: ["look", "f"] },
				f: { label: label("f") },
			},
		});
		assert.deepEqual(both.all.toSorted(), ["a", "b", "f"]);
		// An admission grants the kind's ticks among an answer's; unknown ones give nothing (R3).
		assert.deepEqual(ownTicks(both, ["b", "gone", "f"]), ["b", "f"]);
		assert.deepEqual(ownTicks(both, []), []);
	});

	it("types its declaration: what a tick gives, what a default grant names, which names are grantable", () => {
		const typed = (declare: () => unknown) => assert.throws(declare);
		typed(() =>
			defineThing("test.typed", {
				version: 1,
				methods: { look: method() },
				// @ts-expect-error: "peek" is no member or flag tick.
				ticks: { see: { label: label("see"), gives: ["peek"] } },
			}),
		);
		typed(() =>
			defineThing("test.typed", {
				version: 1,
				methods: { look: method() },
				// @ts-expect-error: `b` gives of its own, so it is no flag tick another tick can give.
				ticks: { a: { label: label("a"), gives: ["b"] }, b: { label: label("b"), gives: ["look"] } },
			}),
		);
		typed(() =>
			defineThing("test.typed", {
				version: 1,
				methods: { look: method() },
				ticks: { see: { label: label("see"), gives: ["look"] } },
				// @ts-expect-error: "fly" is no tick of the kind.
				defaultGrants: { everyone: ["fly"] },
			}),
		);
		typed(() =>
			defineThing("test.typed", {
				version: 1,
				// @ts-expect-error: tick names starting with `@` are reserved (item 113).
				ticks: { "@mine": { label: label("mine") } },
			}),
		);
		typed(() =>
			defineThing("test.typed", {
				version: 1,
				methods: { look: method() },
				ticks: {},
				// @ts-expect-error: settings are state members.
				settings: ["look"],
			}),
		);
		// A kind's settings name its state members: `configure` gets those keys only.
		const facet = (host: Parameters<Parameters<typeof defineFacet>[0]>[0]) =>
			serveThing(host, Kind, {
				implement: () => ({}) as never,
				configure: async (_thing, settings) => {
					const title: unknown = settings.title;
					// @ts-expect-error: `secret` is no setting of the kind.
					const secret: unknown = settings.secret;
					assert.deepEqual([title, secret], [undefined, undefined]);
				},
			});
		assert.equal(typeof facet, "function");
		const ticks: readonly ("edit" | "export" | "see")[] = Kind.all;
		assert.equal(ticks.length, 3);
		// @ts-expect-error: `secret` is a member, granted through the tick that gives it.
		const member: (typeof Kind.all)[number] = "secret";
		assert.equal(member, "secret");
	});

	it("keeps the kind's ticks among the names an admission is to grant; an unknown tick gives nothing", () => {
		assert.deepEqual(ownTicks(Kind, ["edit", "see", "fly"]), ["edit", "see"]);
		assert.deepEqual(ownTicks(Kind, ["fly"]), []);
	});
});
