// The server registry finds contributed request types by qualified name, not declarations alone.

import assert from "node:assert/strict";
import { test } from "node:test";
import { createHost } from "@earendil-works/chord";
import { BACKGROUND_CONTEXT as context, defineFacet, obj, type P4Principal, plugin, str } from "@earendil-works/p4/v1";
import { serveRequestTypes } from "@earendil-works/p4/v1/server";
import { RequestTypes, requestTypesOf } from "../../src/things/request-server.ts";

test("the server registry finds contributed request types by qualified name", async () => {
	const requests = plugin("test.requests");
	const declaration = { version: 1, input: obj({ question: str() }), answeredBy: { atLeast: "participant" } } as const;
	const poll = requests.request("poll", declaration);
	const draft = requests.request("draft", declaration);
	const host = createHost<P4Principal>({ onError: () => {} });
	try {
		await host.load(
			[
				{
					name: "pi.things",
					facet: defineFacet((host) => {
						host.serve(RequestTypes, { compose: (table, { report }) => requestTypesOf(table, report) });
					}),
				},
				{
					name: "test.requests",
					facet: defineFacet((_host, self) => serveRequestTypes(self, [poll])),
				},
			],
			context,
		);
		const registry = await host.registry(RequestTypes, context);
		assert.equal(registry.value.get("test.requests.poll")?.value, poll);
		assert.equal(registry.value.has(draft.name), false);
	} finally {
		await host.close(context);
	}
});
