// What a provider calls (`flow.ts`, ERNDL-1272): a new subject makes a person (`makes: "person"`) or is refused
// (`"none"`); the same subject signs in the same person again, with a second sign-in; `identify` maps an identity to a
// person the provider knows; `groups` replace the provider's group set of the person, and only the flow writes them;
// `revokeIdentity` ends every sign-in of that identity and none of the person's others; a person removed while the
// sign-in is issued gets it revoked, also when the removal's sign-outs ran before the sign-in existed (a journal facet
// stands in for `SignIns` and holds the issue while the removal finishes); one renamed meanwhile is signed in under the
// new name; an identity whose person a removal took is unknown again. A verified roster does not reuse a historical
// mapping to the machine's owner, but still honors other previously linked people.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PersonId,
	query,
	type Reference,
	type SignInId,
} from "@earendil-works/pi-roam/v1";
import { PersonsRemoved } from "@earendil-works/pi-roam/v1/server";
import { ids, owner as machineOwner, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { SignInFlow, SignIns } from "../contract.server.ts";
import { serveFlow } from "../flow.ts";
import { nameIssued } from "../names.ts";
import { SignInsTable } from "../sign-ins.ts";
import { request, type SignInWorld, signInWorld } from "./support.ts";

let w: SignInWorld;
let flow: Reference<typeof SignInFlow>;
let signIns: Reference<typeof SignIns>;
let store: TestThings;

beforeEach(async () => {
	w = await signInWorld(context);
	flow = await w.host.get(SignInFlow, {}, context);
	signIns = await w.host.get(SignIns, {}, context);
	store = await thingsStore(w.host, context);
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
		const row = await store.person(first.person, context);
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
		assert.equal((await w.fetch(request("/_pi-roam/signed-in", { token: second.issued.token }))).status, 200);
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
			const rows = await store.groupsOf(ada.person, context);
			const names = [];
			for (const { group } of rows) names.push((await store.group(group, context))?.name);
			return names.sort();
		};
		assert.deepEqual(await groupsOf(), ["Admins", "Staff"]);
		await complete("ada@idp", { groups: ["Staff"] });
		assert.deepEqual(await groupsOf(), ["Staff"]);
	});

	it("treats an identity whose person a removal took as unknown: a new person", async () => {
		const ada = signedIn(await complete("ada@idp"));
		await store.deleteEverythingFrom(
			{ source: { kind: "plugin", plugin: ids.plugin("pi.sign-in"), name: "idp" } },
			context,
		);
		assert.equal((await store.person(ada.person, context)) === undefined ? 0 : 1, 0);
		// The removal's sign-outs run after its commit.
		await eventually(
			async () => (await w.fetch(request("/_pi-roam/signed-in", { token: ada.issued.token }))).status,
			(status) => status === 401,
		);
		const again = signedIn(await complete("ada@idp"));
		assert.notEqual(again.person, ada.person);
	});
});

describe("a verified roster", () => {
	const source = { plugin: ids.plugin("test.roster"), provider: "idp", scope: "org" };
	const subject = "ada@idp";
	const members = [{ subject, name: "Ada" }];

	it("repairs an old mapping to the machine's owner without replacing the enrolled person", async () => {
		await flow.syncPeople({ source, members }, context);
		const enrolled = signedIn(await complete(subject, { makes: "none" }));
		const owner = await machineOwner(w, context);
		// Simulate the old owner sign-in: the mapping was overwritten, but its token has its own principal.
		await flow.identify({ provider: source.provider, subject, person: owner.person }, context);
		const old = signedIn(await complete(subject, { makes: "none" }));
		assert.equal(old.person, owner.person);

		await flow.syncPeople({ source, members }, context);
		const repaired = signedIn(await complete(subject, { makes: "none" }));
		assert.equal(repaired.person, enrolled.person, "the historical owner mapping cannot take over an enrollment");
		assert.equal((await store.person(enrolled.person, context))?.name, "Ada");
		const kept = await signIns.verify(old.issued.token, context);
		assert.ok(kept?.kind === "person");
		assert.equal(kept.person, owner.person, "the historical owner sign-in token still works");
	});

	it("still uses a previously linked Pi person without renaming them", async () => {
		const person = await store.createPerson(
			{ name: "Local name", madeBy: { kind: "plugin", plugin: source.plugin } },
			context,
		);
		await flow.identify({ provider: source.provider, subject, person }, context);
		await flow.syncPeople({ source, members }, context);
		assert.equal(signedIn(await complete(subject, { makes: "none" })).person, person);
		assert.equal((await store.person(person, context))?.name, "Local name");
		assert.equal((await store.persons(context)).length, 2, "no duplicate roster person is created");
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
			if (token !== undefined) assert.equal((await w.fetch(request("/_pi-roam/signed-in", { token }))).status, 401);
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
							ofProvider: (_args: { provider: string }) => query(SignInsTable),
							ofPersonByLastUse: (_args: { person: PersonId }) => query(SignInsTable),
						},
					),
					people: object.ordered(async () => ({ value: [], detach: () => {} })),
					issue: async ({ person }) => {
						issueStarted.resolve();
						await allowIssue.promise;
						recorded.set(ISSUED, person);
						return { signIn: ISSUED, token: "journal" };
					},
					revoke: async ({ person, signIn }) => recorded.get(signIn) === person && recorded.delete(signIn),
					providerOf: async () => null,
					verify: async () => null,
					revokeOf: async () => null,
					named: async () => null,
					urlToken: async () => {
						throw new Error("unused");
					},
				};
			});
		});
		const journaled = await world(context, [{ name: "test-journal", facet: journal }]);
		try {
			const things = await thingsStore(journaled.host, context);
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

describe("a completion racing a rename", () => {
	it("names a sign-in until its person's name stays: a rename told between the read and the write is not undone", async () => {
		const ada = signedIn(await complete("s1", { name: "Old" }));
		const names = ["First", "Second", "Second"];
		const written: string[] = [];
		const named = async ({ persons }: { persons: { name: string }[] }) => {
			written.push(...persons.map(({ name }) => name));
			return null;
		};
		const now = async () => ({ person: ada.person, name: names.shift()! });
		const last = await nameIssued("Old", now, { named }, context);
		assert.deepEqual([written, last.name], [["First", "Second"], "Second"]);
	});

	it("signs in under the person's name now, whatever the order", async () => {
		for (let turns = 0; turns < 12; turns++) {
			const subject = `r${turns}`;
			const { person } = signedIn(await complete(subject, { name: "Old" }));
			const renaming = (async () => {
				for (let i = 0; i < turns; i++) await new Promise((done) => setImmediate(done));
				await store.renamePerson({ person, name: "New" }, context);
			})();
			const { token } = signedIn(await complete(subject, { groups: ["Staff"] })).issued;
			await renaming;
			await eventually(
				async () => (await signIns.verify(token, context)) as { readonly name?: string } | null,
				(principal) => principal?.name === "New",
			);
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
		const status = async (token: string) => (await w.fetch(request("/_pi-roam/signed-in", { token }))).status;
		assert.deepEqual(
			[await status(first.issued.token), await status(second.issued.token), await status(kept.issued.token)],
			[401, 401, 200],
		);
		assert.deepEqual(w.closed.toSorted(), [first.issued.signIn, second.issued.signIn].toSorted());
	});
});
