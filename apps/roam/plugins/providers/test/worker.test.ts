// The providers plugin on a session's worker (`worker.ts`; target §6, §7), built and loaded as a worker loads it: each
// built-in kind and the compatible kind registered (no part of its own) with its request code (`ModelProviderCode`); the interface's one part
// gives a provider per held model provider with Use whose kind has request code, under its thing's id (none without
// Use, none for a kind without code), the interface's namespace with its models, config and configure tools (the same
// tool objects for every give),
// prompt cache warming's hooks (the same for every give), `again`, `effect` and `ready`.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PiRoamPrincipal,
	type PluginFacet,
} from "@earendil-works/pi-roam/v1";
import { ids, type TestedPlugin, testPlugin } from "@earendil-works/pi-roam/v1/testing";
import {
	type HeldThing,
	InterfaceHarnessParts,
	SessionHarness,
	type SessionObjects,
	SessionSettings,
	ThingHarnessParts,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { serveHarnessParts } from "../../../test/harness-parts.ts";
import { builtInModelProviders, CompatibleKind, ModelProviderV2 } from "../contract.ts";
import { ModelProviderCode } from "../contract.worker.ts";

/** The providers plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/**
 * What the harness plugin gives the worker's other plugins: the kinds' parts' registries, the session's settings and
 * harness (none).
 */
const STUBS: readonly PluginFacet<PiRoamPrincipal>[] = [
	{
		name: "pi.harness",
		facet: defineFacet((host) => {
			serveHarnessParts(host);
			host.serve(SessionSettings, { compose: () => null });
			host.serve(SessionHarness, { compose: () => undefined });
		}),
	},
];

let tested: TestedPlugin<PiRoamPrincipal>;

before(async () => {
	tested = await testPlugin(ROOT, { kind: "worker", session: ids.session("s1"), stubs: STUBS }, context);
});

after(() => tested.close(context));

/** The session's objects: the part reads them only in its effect, which these cases never run. */
const OBJECTS = {} as SessionObjects;

/** A held model provider of `kind` (the part reads its id, kind, grant and its provider's name). */
const held = (thing: string, kind: string, granted: readonly string[]): HeldThing =>
	({
		thing,
		workspace: "s1",
		depth: 0,
		kind,
		implements: ModelProviderV2.name,
		ref: { info: { value: { providerName: "Anthropic" } } },
		granted: new Set(granted),
	}) as unknown as HeldThing;

describe("the providers plugin on a worker", () => {
	it("registers each built-in kind and the compatible kind with no part of its own, and its request code", async () => {
		const names = [...builtInModelProviders().map(({ name }) => name), CompatibleKind.name];
		const kinds = (await tested.host.registry(ThingHarnessParts, context)).value;
		assert.deepEqual(
			[...kinds.values()].map(({ value }) => [value.kind, value.part]),
			names.map((name) => [name, undefined]),
		);
		const code = (await tested.host.registry(ModelProviderCode, context)).value;
		assert.deepEqual([...code.keys()], names);
	});

	it("gives a provider per held model provider with Use whose kind has request code, under its thing's id", async () => {
		const parts = (await tested.host.registry(InterfaceHarnessParts, context)).value.get(ModelProviderV2.name);
		assert.equal(parts?.length, 1);
		const part = parts![0]!.value.part;
		const things = [
			held("with-use", "pi.providers.anthropic", ["use"]),
			held("without-use", "pi.providers.anthropic", []),
			held("no-code", "other.kind", ["use"]),
		];
		// The interface's part takes the things held as the interface: these stand in for them.
		const first = part(things as never, OBJECTS);
		assert.deepEqual(
			first.providers?.map(({ id }) => id),
			["with-use"],
		);
		assert.equal(
			first.description,
			"The models this session's agents may use, with each one's provider and id; a model provider's " +
				"configuration (`config`, `configure`: Admin).",
		);
		assert.deepEqual(
			first.tools?.map(({ name }) => name),
			[
				"pi__providers__model_provider__models",
				"pi__providers__model_provider__config",
				"pi__providers__model_provider__configure",
			],
		);
		assert.ok(first.again !== undefined && first.effect !== undefined && first.ready !== undefined);
		assert.equal(first.hooks?.length, 2, "prompt cache warming's hooks: the generation's and the compaction's");
		const second = part(things as never, OBJECTS);
		assert.equal(second.tools, first.tools);
		assert.equal(second.hooks, first.hooks);
		assert.equal(second.providers?.[0], first.providers?.[0]);
	});
});
