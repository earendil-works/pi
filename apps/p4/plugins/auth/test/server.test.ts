// The flow registry composes contributions even without Providers.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type FlowName } from "@earendil-works/p4/v1";
import { type CredentialFlow, CredentialFlows } from "@earendil-works/p4/v1/server";
import { type World, world } from "../../things/test/world.ts";
import auth from "../server.ts";

let w: World | undefined;

afterEach(async () => {
	await w?.close(context);
	w = undefined;
});

const name = "test.twice" as FlowName;
/** A flow named `flow` of no model provider. */
const flowOf = (flow: FlowName): CredentialFlow => ({
	flow,
	methods: [{ method: "token", label: { namespace: "test", key: "token", params: [] } }],
	run: async () => ({}),
});

describe("the flows registry", () => {
	it("keeps the first by plugin name of a flow two plugins contribute, and reports the second", async () => {
		const first = flowOf(name);
		const second = flowOf(name);
		w = await world(context, [
			{ name: "pi.auth", facet: auth },
			{ name: "test-a", facet: defineFacet((_host, self) => self.contribute(CredentialFlows, [first])) },
			{ name: "test-b", facet: defineFacet((_host, self) => self.contribute(CredentialFlows, [second])) },
		]);
		const flows = (await w.host.registry(CredentialFlows, context)).value;
		assert.equal(flows.get(name)?.value, first);
		assert.equal(flows.get(name)?.plugin, "test-a");
		assert.ok(w.errors.some((error) => JSON.stringify(error).includes("contributed twice")));
	});
});
