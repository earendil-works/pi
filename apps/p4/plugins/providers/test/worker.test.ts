// The providers plugin on a session's worker (`worker.ts`; target §6, §7), built and loaded as a worker loads it: each
// built-in kind registered (no part of its own) with its request code (`ModelProviderCode`); the interface's one part
// gives a provider per held model provider with Use whose kind has request code, under its thing's id (none without
// Use, none for a kind without code), the `models` namespace with `models_list` (the same tool object for every give),
// `again`, `effect` and `ready`.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, type P4Principal, type PluginFacet } from "@earendil-works/p4/v1";
import { ids, type TestedPlugin, testPlugin } from "@earendil-works/p4/v1/testing";
import {
	type HarnessSession,
	type HeldThing,
	InterfaceHarnessParts,
	SessionSettings,
	ThingHarnessParts,
} from "@earendil-works/p4/v1/worker";
import thingsWorker from "../../things/worker.ts";
import { BUILT_IN_MODEL_PROVIDERS, ModelProviderV1 } from "../contract.ts";
import { ModelProviderCode } from "../contract.worker.ts";

/** The providers plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** What the worker's other plugins give: the things plugin's registries, the session's settings (none). */
const STUBS: readonly PluginFacet<P4Principal>[] = [
	{ name: "@earendil-works/p4-things", facet: thingsWorker },
	{
		name: "@earendil-works/p4-harness",
		facet: defineFacet((host) => host.serve(SessionSettings, { compose: () => null })),
	},
];

let tested: TestedPlugin<P4Principal>;

before(async () => {
	tested = await testPlugin(ROOT, { kind: "worker", session: ids.session("s1"), stubs: STUBS }, context);
});

after(() => tested.close(context));

const SESSION: HarnessSession = {
	session: ids.session("s1"),
	workspace: ids.workspace("s1"),
	things: () => [],
	hold: () => {
		throw new Error("no session-scoped object here");
	},
	location: async () => undefined,
};

/** A held model provider of `kind` (the part reads its id, kind, grant and its provider's name). */
const held = (thing: string, kind: string, granted: readonly string[]): HeldThing =>
	({
		thing,
		workspace: "s1",
		depth: 0,
		kind,
		implements: ModelProviderV1.name,
		ref: { info: { value: { providerName: "Anthropic" } } },
		granted: new Set(granted),
	}) as unknown as HeldThing;

describe("the providers plugin on a worker", () => {
	it("registers each built-in kind with no part of its own, and its request code", async () => {
		const kinds = (await tested.host.registry(ThingHarnessParts, context)).value;
		assert.deepEqual(
			[...kinds.values()].map(({ value }) => [value.kind, value.part]),
			BUILT_IN_MODEL_PROVIDERS.map(({ name }) => [name, undefined]),
		);
		const code = (await tested.host.registry(ModelProviderCode, context)).value;
		assert.deepEqual(
			[...code.keys()],
			BUILT_IN_MODEL_PROVIDERS.map(({ name }) => name),
		);
	});

	it("gives a provider per held model provider with Use whose kind has request code, under its thing's id", async () => {
		const parts = (await tested.host.registry(InterfaceHarnessParts, context)).value.get(ModelProviderV1.name);
		assert.equal(parts?.length, 1);
		const part = parts![0]!.value.part;
		const things = [
			held("with-use", "@earendil-works/p4-providers.anthropic", ["use"]),
			held("without-use", "@earendil-works/p4-providers.anthropic", []),
			held("no-code", "other.kind", ["use"]),
		];
		// The interface's part takes the things held as the interface: these stand in for them.
		const first = part(things as never, SESSION);
		assert.deepEqual(
			first.providers?.map(({ id }) => id),
			["with-use"],
		);
		assert.equal(first.namespace?.name, "models");
		assert.deepEqual(
			first.tools?.map(({ name }) => name),
			["models_list"],
		);
		assert.ok(first.again !== undefined && first.effect !== undefined && first.ready !== undefined);
		const second = part(things as never, SESSION);
		assert.equal(second.tools?.[0], first.tools?.[0]);
		assert.equal(second.providers?.[0], first.providers?.[0]);
	});
});
