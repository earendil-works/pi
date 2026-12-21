// A kept model provider's setup (`provider-setup.ts`, `keptSetup`), pure: its entry at its declaration's layer in the
// state now, only while the keeper's `settled` holds the thing (a declaration in force whose writes haven't succeeded
// yet leaves it pending, so no request goes out before a credential for another route was dropped); pending while the
// layer can't be read; the same revision for the same entry at the same layer (a comment-only edit, another entry
// changed), a new one when the entry or its layer changed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { type ConfigState, type KeptDeclaration, keyedThingId } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ModelsFileValue } from "../models-file-schema.ts";
import { type FileSetup, keptSetup } from "../provider-setup.ts";

const PI = ids.workspace("pi");
const KIND = ids.kind("pi.providers.anthropic");
const THING = keyedThingId(PI, { kind: "keyed", thingKind: KIND, key: "anthropic" });
const ENTRY = { baseUrl: "https://proxy.example/anthropic", apiKey: "!cat key" };

/** The keeper's declaration of the Anthropic entry at `layer`. */
const declared = (layer: "admin" | "pi" = "pi"): KeptDeclaration => ({
	keeper: ids.plugin("pi.providers"),
	kind: KIND,
	key: "anthropic",
	layer,
	prepared: {},
	file: "models.json",
	generation: 1,
});

/** models.json's state at `generation` with the Pi's layer holding `providers` (`undefined`: unreadable). */
function state(
	generation: number,
	providers: Record<string, JsonValue> | undefined,
	admin: Record<string, JsonValue> = {},
): ConfigState<ModelsFileValue, ModelsFileValue> {
	return {
		name: "models.json",
		generation,
		layers: {
			admin: { kind: "read", value: { providers: admin }, sources: [] },
			pi:
				providers === undefined
					? { kind: "unreadable", problems: [] }
					: { kind: "read", value: { providers }, sources: [] },
		},
		problems: [],
	};
}

/** The file setup `setup` is, asserting it is one. */
function file(setup: ReturnType<typeof keptSetup>): FileSetup {
	assert.ok(setup.kind === "file", `a file setup, not ${setup.kind}`);
	return setup;
}

describe("a kept provider's setup", () => {
	it("is its entry while settled, pending while its declaration is in force but its writes haven't succeeded", () => {
		const inputs = { now: state(1, { anthropic: ENTRY }), declarations: [declared()] };
		assert.equal(keptSetup(THING, PI, { ...inputs, settled: [] }, undefined).kind, "pending", "not settled: pending");
		const setup = file(keptSetup(THING, PI, { ...inputs, settled: [THING] }, undefined));
		assert.deepEqual(setup.entry, ENTRY);
		assert.equal(setup.layer, "pi");
		assert.equal(setup.generation, 1);
		assert.deepEqual(setup.route, { baseUrl: "https://proxy.example/anthropic", models: [] });
	});

	it("is pending with no declaration, or while its layer can't be read", () => {
		const settled = [THING];
		assert.equal(
			keptSetup(THING, PI, { now: state(1, { anthropic: ENTRY }), settled, declarations: [] }, undefined).kind,
			"pending",
		);
		assert.equal(
			keptSetup(THING, PI, { now: state(2, undefined), settled, declarations: [declared()] }, undefined).kind,
			"pending",
		);
	});

	it("keeps its revision for the same entry at the same layer, a new one when either changed", () => {
		const settled = [THING];
		const first = file(
			keptSetup(THING, PI, { now: state(1, { anthropic: ENTRY }), settled, declarations: [declared()] }, undefined),
		);
		const edited = file(
			keptSetup(
				THING,
				PI,
				{
					now: state(2, { other: { apiKey: "x" }, anthropic: { apiKey: "!cat key", baseUrl: ENTRY.baseUrl } }),
					settled,
					declarations: [declared()],
				},
				first,
			),
		);
		assert.equal(edited.revision, first.revision, "the same entry: the same revision");
		assert.equal(edited.generation, 2, "read from the state now");
		const changed = file(
			keptSetup(
				THING,
				PI,
				{
					now: state(3, { anthropic: { ...ENTRY, baseUrl: "https://b.example" } }),
					settled,
					declarations: [declared()],
				},
				edited,
			),
		);
		assert.notEqual(changed.revision, edited.revision, "another entry: another revision");
		const moved = file(
			keptSetup(
				THING,
				PI,
				{
					now: state(4, {}, { anthropic: { ...ENTRY, baseUrl: "https://b.example" } }),
					settled,
					declarations: [declared("admin")],
				},
				changed,
			),
		);
		assert.equal(moved.layer, "admin");
		assert.notEqual(moved.revision, changed.revision, "another layer: another revision");
	});
});
