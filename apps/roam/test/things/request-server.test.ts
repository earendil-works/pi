// The running Things host finds contributed request types and remembers their accepted forms across restarts.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	obj,
	opt,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	type RequestType,
	str,
} from "@earendil-works/pi-roam/v1";
import { serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { pluginFacet } from "@earendil-works/pi-roam/v1/testing";
import { type ThingsHost, thingsHost } from "../../src/api/v1/testing/things-host.ts";
import { RequestTypes } from "../../src/things/request-server.ts";
import { eventually } from "../until.ts";

const requests = plugin("test.requests");
const declaration = { version: 1, input: obj({ question: str() }), answeredBy: { atLeast: "participant" } } as const;

function contributor(...types: readonly RequestType[]): PluginFacet<PiRoamPrincipal> {
	return {
		name: "test.requests",
		facet: defineFacet((_host, self) => serveRequestTypes(self, types)),
	};
}

function recordedForm(host: ThingsHost, name: string) {
	return host.rows("request-forms").find(({ type }) => type === name);
}

async function waitForForm(host: ThingsHost, type: RequestType) {
	return eventually(() => {
		const row = recordedForm(host, type.name);
		assert.ok(row);
		assert.equal(row.version, type.version);
		assert.equal(row.fingerprint, type.fingerprint);
		return row;
	});
}

test("a plugin declares and contributes a majority request using only public imports", async (t) => {
	const facet = await pluginFacet("test/plugins/request-poll", "server", context);
	const host = await thingsHost(context, [facet]);
	t.after(() => host.close(context));
	const registry = await host.host.registry(RequestTypes, context);
	const poll = registry.value.get("roam-test-request-poll.release")?.value;
	assert.ok(poll, "the fixture's request is registered by its qualified name");
	assert.deepEqual(poll.ruleFor({ question: "Ship it?" }), { kind: "majority", field: "vote" });
});

test("the Things registry finds contributed types by qualified name, and records the same form only once", async (t) => {
	const poll = requests.request("poll", declaration);
	const draft = requests.request("draft", declaration);
	const reported = t.mock.method(console, "error", () => {});
	const host = await thingsHost(context, [contributor(poll)]);
	try {
		const registry = await host.host.registry(RequestTypes, context);
		assert.equal(registry.value.get("test.requests.poll")?.value, poll);
		assert.equal(registry.value.has(draft.name), false);
		const original = await waitForForm(host, poll);
		assert.equal(recordedForm(host, draft.name), undefined);

		const samePoll = requests.request("poll", { ...declaration, input: obj({ question: str() }) });
		await host.reload("test.requests", context, contributor(samePoll, draft).facet);
		await waitForForm(host, draft);
		assert.equal(registry.value.get(poll.name)?.value, samePoll);
		assert.deepEqual(recordedForm(host, poll.name), original);
		assert.equal(reported.mock.callCount(), 0);
	} finally {
		await host.close(context);
	}
});

test("the stored form survives a restart and refuses changed schemas and downgrades", async (t) => {
	const poll = requests.request("poll", declaration);
	const changed = { ...declaration, input: obj({ question: str(), detail: opt(str()) }) };
	const incompatible = requests.request("poll", changed);
	const newer = requests.request("poll", {
		...changed,
		version: 2,
		migrate: { input: (old) => old as { question: string }, answer: () => ({}) },
	});
	const reported = t.mock.method(console, "error", () => {});
	const refusals = () =>
		reported.mock.calls.filter(({ arguments: [line] }) =>
			String(line).includes(`incompatible request declaration for ${poll.name}`),
		).length;
	const first = await thingsHost(context, [contributor(poll)]);
	try {
		const original = await waitForForm(first, poll);
		await first.stop(context);
		const reopened = await thingsHost(context, [contributor(incompatible)], { at: first.path });
		try {
			await eventually(refusals, (count) => count === 1);
			assert.deepEqual(recordedForm(reopened, poll.name), original);

			await reopened.reload("test.requests", context, contributor(newer).facet);
			const upgraded = await waitForForm(reopened, newer);
			// The schema now matches the stored form, but the older version still cannot replace it.
			await reopened.reload("test.requests", context, contributor(incompatible).facet);
			await eventually(refusals, (count) => count === 2);
			assert.deepEqual(recordedForm(reopened, poll.name), upgraded);
		} finally {
			await reopened.close(context);
		}
	} finally {
		await first.close(context);
	}
});
