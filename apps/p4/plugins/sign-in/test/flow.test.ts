// What a provider calls (`flow.ts`, ERNDL-1272): a new subject makes a person (`makes: "person"`) or is refused
// (`"none"`); the same subject signs in the same person again, with a second sign-in; `identify` maps an identity to a
// person the provider knows; `groups` replace the provider's group set of the person, and only the flow writes them;
// `revokeIdentity` ends every sign-in of that identity and none of the person's others; a person removed while the
// sign-in is issued gets it revoked, also when the removal's sign-outs ran before the sign-in existed (a journal facet
// stands in for `SignIns` and holds the issue while the removal finishes); an identity whose person a removal took is
// unknown again.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PersonId,
	query,
	type Reference,
	type SignInId,
} from "@earendil-works/p4/v1";
import { PersonsRemoved } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { SignInFlow, SignIns } from "../contract.server.ts";
import { serveFlow } from "../flow.ts";
import { SignInsTable } from "../sign-ins.ts";
import { request, type SignInWorld, signInWorld } from "./support.ts";

let w: SignInWorld;
let flow: Reference<typeof SignInFlow>;
let signIns: Reference<typeof SignIns>;
let store: Reference<typeof ThingsStore>;

beforeEach(async () => {
	w = await signInWorld(context);
	flow = await w.host.get(SignInFlow, {}, context);
	signIns = await w.host.get(SignIns, {}, context);
	store = await w.host.get(ThingsStore, {}, context);
});

afterEach(() => w.close(context));

/** A completion for `subject` of provider `idp`. */
const complete = (subject: string, more: { makes?: "person" | "none"; groups?: string[]; name?: string } = {}) =>
	flow.complete(
		{
			provider: "idp",
			subject,
			name: more.name ?? "Ada",
			makes: more.makes ?? "person",
			label: "a browser",
			kind: "browser",
			...(more.groups === undefined ? {} : { groups: more.groups }),
		},
		context,
	);

/** The person a completion signed in (it must have). */
const signedIn = (done: Awaited<ReturnType<typeof complete>>) => {
	assert.equal(done.kind, "signed-in");
	return done as Extract<typeof done, { kind: "signed-in" }>;
};

describe("a completion", () => {
	it("makes a person for a new subject, signs the same person in again with a second sign-in", async () => {
		const first = signedIn(await complete("ada@idp"));
		const [row] = (await store.persons.one.page({ person: first.person }, 1, context)).items;
		assert.equal(row?.name, "Ada");
		const second = signedIn(await complete("ada@idp"));
		assert.equal(second.person, first.person);
		assert.notEqual(second.issued.signIn, first.issued.signIn);
		const rows = (await signIns.rows.ofPersonByLastUse.page({ person: first.person }, 10, context)).items;
		assert.deepEqual(
			rows.map(({ provider, subject }) => [provider, subject]),
			[
				["idp", "ada@idp"],
				["idp", "ada@idp"],
			],
		);
		assert.equal((await w.fetch(request("/_p4/signed-in", { token: second.issued.token }))).status, 200);
	});

	it("makes one person of two first completions of one subject at once", async () => {
		const [a, b] = await Promise.all([complete("kim@idp"), complete("kim@idp")]);
		assert.equal(signedIn(a).person, signedIn(b).person);
	});

	it("refuses an unknown subject with `makes: none`; `identify` maps one to a known person", async () => {
		assert.deepEqual(await complete("leo@idp", { makes: "none" }), { kind: "refused", reason: "unknown" });
		const leo = await store.createPerson(
			{ name: "Leo", madeBy: { kind: "plugin", plugin: ids.plugin("test.maker") } },
			context,
		);
		await flow.identify({ provider: "idp", subject: "leo@idp", person: leo }, context);
		assert.equal(signedIn(await complete("leo@idp", { makes: "none" })).person, leo);
	});

	it("replaces the provider's groups of the person with the ones it names", async () => {
		const ada = signedIn(await complete("ada@idp", { groups: ["Staff", "Admins"] }));
		const groupsOf = async () => {
			const rows = (await store.groupMembers.ofPerson.page({ person: ada.person }, 100, context)).items;
			const names = [];
			for (const { group } of rows) names.push((await store.groups.one.page({ group }, 1, context)).items[0]?.name);
			return names.sort();
		};
		assert.deepEqual(await groupsOf(), ["Admins", "Staff"]);
		await complete("ada@idp", { groups: ["Staff"] });
		assert.deepEqual(await groupsOf(), ["Staff"]);
	});

	it("treats an identity whose person a removal took as unknown: a new person", async () => {
		const ada = signedIn(await complete("ada@idp"));
		await store.deleteEverythingFrom({ source: { kind: "provider", name: "idp" } }, context);
		assert.equal((await store.persons.one.page({ person: ada.person }, 1, context)).items.length, 0);
		// The removal's sign-outs run after its commit.
		await eventually(
			async () => (await w.fetch(request("/_p4/signed-in", { token: ada.issued.token }))).status,
			(status) => status === 401,
		);
		const again = signedIn(await complete("ada@idp"));
		assert.notEqual(again.person, ada.person);
	});
});

describe("a completion racing a removal (Astra's rule, main's link.test)", () => {
	it("leaves no sign-in of a removed person, whatever the order", async () => {
		const source = { kind: "plugin", plugin: ids.plugin("guests") } as const;
		for (let turns = 0; turns < 6; turns++) {
			const person = await store.createPerson({ name: `P${turns}`, madeBy: source }, context);
			await flow.identify({ provider: "idp", subject: `p${turns}`, person }, context);
			const removal = (async () => {
				for (let i = 0; i < turns; i++) await new Promise((done) => setImmediate(done));
				await store.deleteEverythingFrom({ source }, context);
			})();
			const done = await complete(`p${turns}`, { makes: "none" });
			await removal;
			// Whichever came first: refused, or signed in and then signed out by the removal's sign-outs.
			const token = done.kind === "signed-in" ? done.issued.token : undefined;
			await eventually(
				async () => (await signIns.rows.ofPersonByLastUse.page({ person }, 10, context)).items.length,
				(left) => left === 0,
			);
			if (token !== undefined) assert.equal((await w.fetch(request("/_p4/signed-in", { token }))).status, 401);
		}
	});
	it("ends a sign-in issued after a removal whose sign-outs had nothing to end (Astra)", async () => {
		// `SignIns` here is a journal of the ids issued: its `issue` waits until the removal and its sign-outs finished.
		const issueStarted = Promise.withResolvers<void>();
		const allowIssue = Promise.withResolvers<void>();
		const signOutsFinished = Promise.withResolvers<void>();
		const recorded = new Map<SignInId, PersonId>();
		const ISSUED = ids.signIn("issued");
		const journal = defineFacet((host, self) => {
			serveFlow(host);
			self.contribute(PersonsRemoved, async (persons) => {
				for (const [signIn, person] of recorded) if (persons.includes(person)) recorded.delete(signIn);
				signOutsFinished.resolve();
			});
			host.serve(SignIns, (_params, object) => {
				const table = object.table(SignInsTable);
				return {
					rows: object.queries(
						table,
						{ map: ({ hash: _hash, person: _person, ...row }) => row },
						{
							all: (_args: Record<never, never>) => query(SignInsTable),
							ofIdentity: (_args: { provider: string; subject: string }) => query(SignInsTable),
							ofPersonByLastUse: (_args: { person: PersonId }) => query(SignInsTable),
						},
					),
					issue: async ({ person }) => {
						issueStarted.resolve();
						await allowIssue.promise;
						recorded.set(ISSUED, person);
						return { signIn: ISSUED, token: "journal" };
					},
					revoke: async ({ person, signIn }) => recorded.get(signIn) === person && recorded.delete(signIn),
					verify: async () => null,
					revokeOf: async () => null,
					urlToken: async () => {
						throw new Error("unused");
					},
				};
			});
		});
		const journaled = await world(context, [{ name: "test-journal", facet: journal }]);
		try {
			const things = await journaled.host.get(ThingsStore, {}, context);
			const journalFlow = await journaled.host.get(SignInFlow, {}, context);
			const source = { kind: "plugin", plugin: ids.plugin("journal") } as const;
			const person = await things.createPerson({ name: "Jo", madeBy: source }, context);
			await journalFlow.identify({ provider: "journal", subject: "jo", person }, context);
			const done = journalFlow.complete(
				{ provider: "journal", subject: "jo", name: "Jo", makes: "none", label: "a phone", kind: "device" },
				context,
			);
			await issueStarted.promise;
			await things.deleteEverythingFrom({ source }, context);
			await signOutsFinished.promise;
			assert.equal(recorded.size, 0, "the sign-outs ran before the sign-in existed");
			allowIssue.resolve();
			assert.deepEqual(await done, { kind: "refused", reason: "removed" });
			assert.deepEqual([...recorded], [], "the completion ended the sign-in it issued");
		} finally {
			allowIssue.resolve();
			await journaled.close(context);
		}
	});
});

describe("an identity's revoke", () => {
	it("ends every sign-in of the identity and none of the person's others", async () => {
		const first = signedIn(await complete("ada@idp"));
		const second = signedIn(await complete("ada@idp"));
		await flow.identify({ provider: "other", subject: "ada", person: first.person }, context);
		const other = await flow.complete(
			{ provider: "other", subject: "ada", name: "Ada", makes: "none", label: "a phone", kind: "device" },
			context,
		);
		const kept = signedIn(other);
		await flow.revokeIdentity({ provider: "idp", subject: "ada@idp" }, context);
		const status = async (token: string) => (await w.fetch(request("/_p4/signed-in", { token }))).status;
		assert.deepEqual(
			[await status(first.issued.token), await status(second.issued.token), await status(kept.issued.token)],
			[401, 401, 200],
		);
		assert.deepEqual(w.closed.toSorted(), [first.issued.signIn, second.issued.signIn].toSorted());
	});
});
