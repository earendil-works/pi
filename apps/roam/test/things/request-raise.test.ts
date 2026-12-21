// Trusted server raises through real Things and RequestInbox: audience, source, and retry rules on a separate world per case.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	AllPeople,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	NO_TIME,
	obj,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	Question,
	RequestInbox,
	type Role,
	type Rung,
	str,
} from "@earendil-works/pi-roam/v1";
import { People, raiseAsServer, serveRequestTypes, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

type Person = Extract<PiRoamPrincipal, { kind: "person" }>;

const by = { kind: "plugin", plugin: ids.plugin("test.raise") } as const;
const OtherQuestion = plugin("test.raise").request("other-question", {
	version: 1,
	input: obj({ question: str() }),
	answeredBy: { atLeast: "participant" },
});
const EMPTY_INBOX = { rows: [], count: 0 };
const recipientRefusal = (error: unknown) =>
	isChordError(error, "invalid") && error.message === "One or more recipients may not answer this request.";

async function setup(t: TestContext, facets: readonly PluginFacet<PiRoamPrincipal>[] = []) {
	const w = await world(context, facets);
	t.after(() => w.close(context));
	const things = await w.host.get(Things, {}, context);
	const store = await thingsStore(w.host, context);
	const place = (name: string, parent = store.pi) =>
		store.makeWorkspace({ workspace: parent, kind: TestArea.name, name, input: {}, by }, context);
	const workspace = await place("Release");
	const role = ({ person }: Person, role: Role, at = workspace) =>
		store.setRole({ workspace: at, party: { kind: "person", person }, role, source: by, by }, context);
	const person = async (name: string, rung: Rung, at = workspace): Promise<Person> => {
		const principal = {
			kind: "person",
			name,
			person: await store.createPerson({ name, madeBy: by }, context),
		} as const;
		await role(principal, rung, at);
		return principal;
	};
	return {
		w,
		things,
		store,
		place,
		role,
		person,
		args: { workspace, by, input: { question: "Ship now?" }, why: "Release ready" },
	};
}

function inboxOf(w: World, principal: Person) {
	return w.host.root(
		async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			const { rows } = await inbox.page({ closed: false, limit: 10 }, ctx);
			return { rows, count: await inbox.count({}, ctx) };
		},
		context,
		{ principal },
	);
}

describe("raiseAsServer", () => {
	it("raises a built-in Question for people who can answer in the workspace", async (t) => {
		const { w, things, args, person } = await setup(t);
		const ada = await person("Ada", "participant");
		const viewer = await person("Viewer", "viewer");
		const input = { ...args.input, choices: ["Yes", "Later"] };
		const { request, status } = await raiseAsServer(things, Question, { ...args, input }, context);
		assert.equal(status, "open");
		const { rows, count } = await inboxOf(w, ada);
		assert.equal(count, 1);
		assert.equal(rows.length, 1);
		const [row] = rows;
		assert.ok(row);
		assert.equal(row.request, request);
		assert.equal(row.workspace, args.workspace);
		assert.equal(row.type, Question.name);
		assert.deepEqual(row.input, input);
		assert.equal(row.description, input.question);
		assert.equal(row.why, args.why);
		assert.equal(row.canAnswer, true);
		assert.equal(row.eligible, 1);
		assert.deepEqual(await inboxOf(w, viewer), EMPTY_INBOX);
	});

	it("honors explicit recipients and uses the same refusal for absent and ineligible people", async (t) => {
		const { w, things, args, person } = await setup(t);
		const ada = await person("Ada", "participant");
		const bo = await person("Bo", "participant");
		const asker = await person("Asker", "viewer");
		const ask = { ...args, by: { kind: "person", person: asker.person } as const };
		const { request } = await raiseAsServer(things, Question, { ...ask, to: [ada.person] }, context);
		for (const person of [ids.person("absent"), asker.person]) {
			await assert.rejects(
				raiseAsServer(things, Question, { ...ask, to: [ada.person, person] }, context),
				recipientRefusal,
			);
		}
		const recipient = await inboxOf(w, ada);
		assert.equal(recipient.count, 1);
		assert.deepEqual(
			recipient.rows.map((row) => row.request),
			[request],
		);
		assert.deepEqual(await inboxOf(w, bo), EMPTY_INBOX);
		const observer = await inboxOf(w, asker);
		assert.equal(observer.count, 0);
		assert.deepEqual(
			observer.rows.map((row) => [row.request, row.canAnswer]),
			[[request, false]],
		);
	});

	it("uses owner fallback only when the chosen audience has no ordinary recipients", async (t) => {
		const { w, things, args, person } = await setup(t);
		const people = await w.host.get(People, {}, context);
		const owner: Person = { kind: "person", ...(await people.owner({}, context)) };
		const fallback = await raiseAsServer(things, Question, args, context);
		const ada = await person("Ada", "participant");
		const ordinary = await raiseAsServer(things, Question, args, context);
		const explicit = await raiseAsServer(things, Question, { ...args, to: [owner.person] }, context);
		await assert.rejects(
			raiseAsServer(things, Question, { ...args, to: [ada.person, owner.person] }, context),
			recipientRefusal,
		);
		const owners = await inboxOf(w, owner);
		assert.equal(owners.count, 2);
		assert.deepEqual(
			owners.rows.map((row) => row.request),
			[explicit.request, fallback.request],
		);
		const ordinaryInbox = await inboxOf(w, ada);
		assert.equal(ordinaryInbox.count, 1);
		assert.deepEqual(
			ordinaryInbox.rows.map((row) => row.request),
			[ordinary.request],
		);
	});

	for (const grant of ["none", "viewer", "blocked by Private"] as const) {
		it(`treats a system Admin as fallback when the owner's ordinary grant is ${grant}`, async (t) => {
			const { w, things, store, args, place, role, person } = await setup(t);
			const people = await w.host.get(People, {}, context);
			const owner: Person = { kind: "person", ...(await people.owner({}, context)) };
			const workspace =
				grant === "blocked by Private" ? await place("Private release", args.workspace) : args.workspace;
			await role(owner, grant === "blocked by Private" ? "participant" : grant);
			if (grant === "blocked by Private") await store.setPrivate({ workspace, private: true }, context);
			const ask = { ...args, workspace };

			const fallback = await raiseAsServer(things, Question, ask, context);
			const ada = await person("Ada", "participant", workspace);
			const ordinary = await raiseAsServer(things, Question, ask, context);

			const owners = await inboxOf(w, owner);
			assert.deepEqual(
				owners.rows.map(({ request, canAnswer }) => ({ request, canAnswer })),
				[{ request: fallback.request, canAnswer: true }],
				"the owner is eligible but only receives the implicit request without ordinary recipients",
			);
			assert.equal(owners.count, 1);
			const recipient = await inboxOf(w, ada);
			assert.equal(recipient.count, 1);
			assert.partialDeepStrictEqual(recipient.rows, [{ request: ordinary.request, eligible: 1, canAnswer: true }]);

			// An explicit audience may still include both when the owner has a non-system row on the path.
			const explicit = await raiseAsServer(things, Question, { ...ask, to: [ada.person, owner.person] }, context);
			assert.partialDeepStrictEqual((await inboxOf(w, owner)).rows[0], {
				request: explicit.request,
				eligible: 2,
				canAnswer: true,
			});
		});
	}

	// Astra, ERNDL-1551 step 2 round 2: an explicit audience's owner counted role rows only, not an elevation.
	it("keeps an owner named beside Ada ordinary by their elevation on the path", async (t) => {
		const { w, things, store, args, person } = await setup(t);
		const people = await w.host.get(People, {}, context);
		const owner: Person = { kind: "person", ...(await people.owner({}, context)) };
		const ada = await person("Ada", "participant");
		const party = { kind: "person", person: owner.person } as const;
		await store.elevate({ workspace: args.workspace, party, until: NO_TIME, by: args.by }, context);
		const explicit = await raiseAsServer(things, Question, { ...args, to: [ada.person, owner.person] }, context);
		assert.deepEqual(
			(await inboxOf(w, owner)).rows.map(({ request }) => request),
			[explicit.request],
			"the owner an ordinary recipient by the elevation",
		);
	});

	it("refuses a removed person as a trusted raise's source without writing the request or memberships", async (t) => {
		const { w, things, args, person } = await setup(t);
		const asker = await person("Asker", "participant");
		const ada = await person("Ada", "participant");
		const people = await w.host.get(People, {}, context);
		const owner: Person = { kind: "person", ...(await people.owner({}, context)) };
		await w.host.root(
			async (ctx) => (await ctx.get(AllPeople, {})).removePerson({ person: asker.person }, ctx),
			context,
			{ principal: owner },
		);
		assert.equal(
			w.rows("persons").some(({ person }) => person === asker.person),
			false,
		);

		await assert.rejects(
			raiseAsServer(things, Question, { ...args, by: { kind: "person", person: asker.person } }, context),
			{ code: "invalid", reason: "args" },
		);
		assert.deepEqual(w.rows("requests"), []);
		assert.deepEqual(w.rows("request-addressees"), []);
		assert.deepEqual(await inboxOf(w, ada), EMPTY_INBOX);
	});

	it("keeps the electorate fixed while checking current roles for answerability", async (t) => {
		const { w, things, args, person, role } = await setup(t);
		const ada = await person("Ada", "participant");
		const bo = await person("Bo", "viewer");
		const { request } = await raiseAsServer(things, Question, args, context);
		await role(ada, "viewer");
		await role(bo, "participant");
		const demoted = await inboxOf(w, ada);
		assert.equal(demoted.count, 0);
		assert.deepEqual(
			demoted.rows.map((row) => [row.request, row.eligible, row.canAnswer]),
			[[request, 1, false]],
		);
		assert.deepEqual(await inboxOf(w, bo), EMPTY_INBOX);
		await role(ada, "participant");
		assert.equal((await inboxOf(w, ada)).count, 1);
	});

	it("deduplicates concurrent keyed raises only within the same workspace, type, and asker", async (t) => {
		const { w, things, args, place, person, role } = await setup(t, [
			{
				name: "test.raise",
				facet: defineFacet((_host, self) => serveRequestTypes(self, [OtherQuestion])),
			},
		]);
		const ada = await person("Ada", "participant");
		const elsewhere = await place("Elsewhere");
		await role(ada, "participant", elsewhere);
		const keyed = { ...args, key: "ship" };
		const [first, retry] = await Promise.all([
			raiseAsServer(things, Question, keyed, context),
			raiseAsServer(things, Question, keyed, context),
		]);
		assert.deepEqual(retry, first);
		const differentPlace = await raiseAsServer(things, Question, { ...keyed, workspace: elsewhere }, context);
		const differentType = await raiseAsServer(things, OtherQuestion, keyed, context);
		const differentAsker = await raiseAsServer(
			things,
			Question,
			{ ...keyed, by: { kind: "plugin", plugin: ids.plugin("test.other-asker") } },
			context,
		);
		const requests = new Set([first.request, differentPlace.request, differentType.request, differentAsker.request]);
		assert.equal(requests.size, 4);
		const { rows, count } = await inboxOf(w, ada);
		assert.equal(count, 4);
		assert.deepEqual(new Set(rows.map((row) => row.request)), requests);
	});

	it("refuses a declared but unregistered request type", async (t) => {
		const { w, things, args, person } = await setup(t);
		const ada = await person("Ada", "participant");
		await assert.rejects(raiseAsServer(things, OtherQuestion, args, context), (error) =>
			isChordError(error, "invalid"),
		);
		assert.deepEqual(await inboxOf(w, ada), EMPTY_INBOX);
	});

	it("permits a shorter lifetime but refuses raises past the type's limit", async (t) => {
		const { w, things, args, person } = await setup(t);
		const ada = await person("Ada", "participant");
		const lasts = 60 * 60_000;
		const { request } = await raiseAsServer(things, Question, { ...args, lasts }, context);
		await assert.rejects(raiseAsServer(things, Question, { ...args, lasts: Question.lasts + 1 }, context), (error) =>
			isChordError(error, "invalid"),
		);
		const { rows, count } = await inboxOf(w, ada);
		assert.equal(count, 1);
		const [row] = rows;
		assert.ok(row);
		assert.equal(row.request, request);
		assert.equal(row.expiresAt - row.raisedAt, lasts);
	});
});
