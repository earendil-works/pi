// Owner admission, independent source reads and the read-only answer of the party picker's people discovery.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type P4Principal,
	type PluginFacet,
	until,
	withCancel,
} from "@earendil-works/p4/v1";
import { type PartyPickerSource, PartyPickerSources } from "@earendil-works/p4/v1/server/things";
import { ids, owner, person, testServer, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { world } from "../../../test/things/world.ts";
import { PartyPickerDiscovery } from "../party-picker-discovery-contract.ts";
import server from "../server.ts";

const THINGS = { name: "things", facet: server };
const ANN = { key: "same-key", label: "Ann", detail: "ann@example.test" };
const LEO = { key: "same-key", label: "Leo" };
const TYPE = "test.second-picker-source";

function source(name: string, value: PartyPickerSource): PluginFacet<P4Principal> {
	return { name, facet: defineFacet((_host, self) => self.contribute(PartyPickerSources, value)) };
}

async function start(t: TestContext, ...contributors: PluginFacet<P4Principal>[]) {
	const pi = await world(context, [THINGS, ...contributors]);
	t.after(() => pi.close(context));
	const asOwner = await owner(pi, context);
	const discover = (principal: P4Principal = asOwner, invocation = context) =>
		pi.host.root(async (ctx) => (await ctx.get(PartyPickerDiscovery, {})).people(ctx), invocation, { principal });
	return { pi, asOwner, discover };
}

describe("PartyPickerDiscovery.people", () => {
	it("is available to an owner client with no providers installed", async (t) => {
		const pi = await testServer({ leaveOut: ["radius"] }, context);
		t.after(() => pi.close(context));
		const client = await pi.client(await owner(pi, context), context);
		const picker = await client.get(PartyPickerDiscovery, {}, context);
		assert.deepEqual(await picker.people(context), []);
	});

	it("never calls a source for a non-owner, even with Admin", async (t) => {
		const people = t.mock.fn(async () => [ANN]);
		const { pi, discover } = await start(t, source("candidate-test", { people }));
		const { pi: root } = await thingsStore(pi.host, context);
		const admin = await person(pi, { name: "Admin", in: [root], role: "admin" }, context);
		const outsider = await person(pi, { name: "Outsider" }, context);
		for (const caller of [
			admin,
			outsider,
			{ kind: "worker", session: ids.session("picker") },
			{ kind: "server" },
		] as const) {
			await assert.rejects(discover(caller), { code: "forbidden" }, "only an owner may discover people");
		}
		assert.equal(people.mock.callCount(), 0, "discovery is refused before a people source runs");
		await discover();
		assert.equal(people.mock.callCount(), 1);
	});

	it("starts both sources without waiting for the first, and keeps same-key rows and their origins separate", async (t) => {
		const secondStarted = Promise.withResolvers<void>();
		t.after(() => secondStarted.resolve());
		const first = t.mock.fn(async () => {
			await secondStarted.promise;
			return [{ ...ANN, internal: "not for the picker" }];
		});
		const second = t.mock.fn(async () => {
			secondStarted.resolve();
			return [LEO];
		});
		const groups = t.mock.fn(async () => []);
		const { pi, discover } = await start(t, {
			name: "candidate-test",
			facet: defineFacet((host, self) => {
				self.contribute(PartyPickerSources, { people: first, groups });
				contribute(host, TYPE, (source) => source.contribute(PartyPickerSources, { people: second, groups }));
			}),
		});
		const store = await thingsStore(pi.host, context);
		const persons = await store.persons(context);
		const roles = await store.rolesAt(store.pi, context);
		assert.equal(first.mock.callCount(), 0, "loading the facet does not discover people");
		assert.deepEqual(await discover(), [
			{ source: { plugin: "candidate-test" }, rows: [ANN] },
			{ source: { plugin: "candidate-test", type: TYPE }, rows: [LEO] },
		]);
		assert.equal(first.mock.callCount(), 1);
		assert.equal(second.mock.callCount(), 1);
		assert.equal(groups.mock.callCount(), 0, "people discovery does not read groups");
		assert.deepEqual(await store.persons(context), persons, "discovery makes no people");
		assert.deepEqual(await store.rolesAt(store.pi, context), roles, "discovery grants no roles");
	});

	it("distinguishes a failed source from an empty answer without hiding other rows", async (t) => {
		const { discover } = await start(
			t,
			source("candidate-failed", {
				people: () => {
					throw new Error("private provider failure");
				},
			}),
			source("candidate-empty", { people: async () => [] }),
			source("candidate-good", { people: async () => [ANN] }),
		);
		assert.deepEqual(
			await discover(),
			[
				{ source: { plugin: "candidate-empty" }, rows: [] },
				{ source: { plugin: "candidate-failed" }, rows: null },
				{ source: { plugin: "candidate-good" }, rows: [ANN] },
			],
			"a failed source has no rows or provider errors in the reply",
		);
	});

	it("still reads people after the things facet reloads with the discovery object held", async (t) => {
		const { pi, asOwner } = await start(t, source("candidate-test", { people: async () => [ANN] }));
		await pi.host.root(
			async (ctx) => {
				const picker = await ctx.get(PartyPickerDiscovery, {});
				const expected = [{ source: { plugin: "candidate-test" }, rows: [ANN] }];
				assert.deepEqual(await picker.people(ctx), expected);
				await pi.reload(THINGS.name, ctx);
				await until(picker.state, (s) => s.kind === "live", within("discovery after reload", ctx));
				assert.deepEqual(await picker.people(ctx), expected);
			},
			context,
			{ principal: asOwner },
		);
	});

	it("passes cancellation to the listing rather than returning it as an unavailable source", async (t) => {
		const started = Promise.withResolvers<Context>();
		const released = Promise.withResolvers<never>();
		const { discover } = await start(
			t,
			source("candidate-cancelled", {
				people: (ctx) => {
					started.resolve(ctx);
					return released.promise;
				},
			}),
		);
		const call = withCancel(context);
		const pending = discover(undefined, call.context);
		try {
			const supplied = await started.promise;
			const reason = new Error("picker closed");
			call.cancel(reason);
			assert.equal(supplied.abortSignal?.aborted, true);
			await assert.rejects(pending);
		} finally {
			released.reject(new Error("end the test listing"));
		}
	});
});
