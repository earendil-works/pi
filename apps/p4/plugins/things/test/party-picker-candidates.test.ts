// The things plugin's on-demand picker listings: all active contributions with their origins.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	contribute,
	createHost,
	defineFacet,
	type HostError,
	type P4Principal,
	type PluginFacet,
	until,
	type Writable,
} from "@earendil-works/p4/v1";
import { PartyPickerCandidates, type PartyPickerCandidatesValue } from "@earendil-works/p4/v1/server/things";
import { testServer, within } from "@earendil-works/p4/v1/testing";
import server from "../server.ts";

const THINGS = { name: "things", facet: server };
const FIRST = "candidate-first";
const SECOND = "candidate-second";
const LIVE = "test.party-picker-source";
const ANN = { key: "p1", label: "Ann", detail: "ann@example.test" };
const LEO = { key: "p1", label: "Leo" };
const TEAM = { key: "g1", label: "Engineering" };
const PEOPLE: PartyPickerCandidatesValue = { people: async () => [ANN] };
const WITH_GROUPS = {
	people: async (_context: Context) => [LEO],
	groups: async (_context: Context) => [TEAM],
} satisfies PartyPickerCandidatesValue;

/** A plugin offering a fixed contribution. */
function source(name: string, value: PartyPickerCandidatesValue | undefined): PluginFacet<P4Principal> {
	return { name, facet: defineFacet((_host, self) => self.contribute(PartyPickerCandidates, value)) };
}

/** A bare host serving the picker registry with the given contributors. */
async function start(t: TestContext, ...contributors: PluginFacet<P4Principal>[]) {
	const errors: HostError[] = [];
	const host = createHost<P4Principal>({ onError: (error) => errors.push(error) });
	t.after(() => host.close(context));
	const loaded = await host.load([THINGS, ...contributors], context);
	assert.deepEqual(loaded.failed, []);
	return { host, errors };
}

/** An optional contribution controlled by a live value, initially unavailable. */
function changingSource() {
	const ready = Promise.withResolvers<Writable<PartyPickerCandidatesValue | undefined>>();
	const facet = defineFacet((host) => {
		contribute(host, LIVE, (self) => {
			const value = self.writable<PartyPickerCandidatesValue | undefined>(undefined);
			self.contribute(PartyPickerCandidates, value);
			ready.resolve(value);
		});
	});
	return { contributor: { name: FIRST, facet }, ready: ready.promise };
}

describe("PartyPickerCandidates", () => {
	it("is served by the built-in things plugin without any contribution", async (t) => {
		const pi = await testServer({}, context);
		t.after(() => pi.close(context));
		assert.deepEqual(
			(await pi.host.registry(PartyPickerCandidates, within("the built-in picker registry", context))).value,
			[],
		);
	});

	it("accepts a contribution supplying only people", async (t) => {
		const { host } = await start(t, source(FIRST, PEOPLE));
		const [entry] = (await host.registry(PartyPickerCandidates, context)).value;
		assert.ok(entry);
		assert.equal(entry.value, PEOPLE);
		assert.equal(entry.value.groups, undefined);
		assert.deepEqual(await entry.value.people(context), [ANN]);
	});

	it("reads neither listing until requested, independently", async (t) => {
		const people = t.mock.fn(WITH_GROUPS.people);
		const groups = t.mock.fn(WITH_GROUPS.groups);
		const offered = { people, groups };
		const otherPeople = t.mock.fn(PEOPLE.people);
		const { host } = await start(t, source(FIRST, offered), source(SECOND, { people: otherPeople }));
		const [entry] = (await host.registry(PartyPickerCandidates, context)).value;
		assert.equal(entry?.value, offered);
		assert.equal(people.mock.callCount(), 0);
		assert.equal(groups.mock.callCount(), 0);
		assert.equal(otherPeople.mock.callCount(), 0);
		assert.deepEqual(await entry.value.groups(context), [TEAM]);
		assert.equal(groups.mock.callCount(), 1);
		assert.equal(people.mock.callCount(), 0);
		assert.deepEqual(await entry.value.people(context), [LEO]);
		assert.equal(people.mock.callCount(), 1);
		assert.equal(groups.mock.callCount(), 1);
		assert.equal(otherPeople.mock.callCount(), 0);
	});

	it("keeps a failed listing distinct from an empty listing", async (t) => {
		const error = new Error("list unavailable");
		const offered: PartyPickerCandidatesValue = {
			people: async () => {
				throw error;
			},
			groups: async () => [],
		};
		const { host } = await start(t, source(FIRST, offered), source(SECOND, PEOPLE));
		const [first, second] = (await host.registry(PartyPickerCandidates, context)).value;
		assert.ok(first && second);
		await assert.rejects(first.value.people(context), error);
		assert.deepEqual(await first.value.groups?.(context), []);
		assert.deepEqual(await second.value.people(context), [ANN]);
	});

	it("follows a watchable becoming available, changing and withdrawing", async (t) => {
		const { contributor, ready } = changingSource();
		const { host } = await start(t, contributor);
		const value = await ready;
		const active = await host.registry(PartyPickerCandidates, context);
		assert.deepEqual(active.value, []);
		value.set(PEOPLE);
		await until(active, (now) => now[0]?.value === PEOPLE, within("people become available", context));
		assert.deepEqual(active.value, [{ plugin: FIRST, type: LIVE, value: PEOPLE }]);
		value.set(WITH_GROUPS);
		await until(active, (now) => now[0]?.value === WITH_GROUPS, within("the source changes", context));
		assert.deepEqual(active.value, [{ plugin: FIRST, type: LIVE, value: WITH_GROUPS }]);
		value.set(undefined);
		await until(active, (now) => now.length === 0, within("the source withdraws", context));
	});

	it("keeps all sources in plugin order, even with the same candidate key", async (t) => {
		// Registration order and candidate keys do not decide which contributions survive.
		const { host, errors } = await start(t, source(SECOND, WITH_GROUPS), source(FIRST, PEOPLE));
		const entries = (await host.registry(PartyPickerCandidates, context)).value;
		assert.deepEqual(
			entries,
			[
				{ plugin: FIRST, value: PEOPLE },
				{ plugin: SECOND, value: WITH_GROUPS },
			],
			"all active sources keep their origin",
		);
		assert.deepEqual(await Promise.all(entries.map(({ value }) => value.people(context))), [[ANN], [LEO]]);
		assert.deepEqual(errors, []);
	});

	it("omits inactive sources without affecting the others", async (t) => {
		const { host, errors } = await start(t, source(FIRST, undefined), source(SECOND, WITH_GROUPS));
		assert.deepEqual(
			(await host.registry(PartyPickerCandidates, context)).value,
			[{ plugin: SECOND, value: WITH_GROUPS }],
			"inactive sources are left out",
		);
		assert.deepEqual(errors, []);
	});

	it("keeps other sources when one withdraws or is removed", async (t) => {
		const { contributor, ready } = changingSource();
		const second = source(SECOND, WITH_GROUPS);
		const { host } = await start(t, contributor, second);
		const value = await ready;
		const active = await host.registry(PartyPickerCandidates, context);
		const other = { plugin: SECOND, value: WITH_GROUPS };
		assert.deepEqual(active.value, [other]);
		value.set(PEOPLE);
		await until(active, (now) => now[0]?.value === PEOPLE, within("the first source becomes available", context));
		assert.deepEqual(active.value, [{ plugin: FIRST, type: LIVE, value: PEOPLE }, other]);
		value.set(undefined);
		await until(active, (now) => now[0]?.value === WITH_GROUPS, within("the first source withdraws", context));
		assert.deepEqual(active.value, [other]);
		value.set(PEOPLE);
		await until(active, (now) => now[0]?.value === PEOPLE, within("the first source returns", context));
		assert.deepEqual((await host.reload([THINGS, second], context)).failed, []);
		assert.deepEqual(active.value, [other]);
	});
});
