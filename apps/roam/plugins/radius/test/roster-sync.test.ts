// Enrollment uses the real Radius sign-in and roster endpoint, then Pi's ordinary people, grants and sign-in flow.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it, type TestContext } from "node:test";
import {
	AllPeople,
	BACKGROUND_CONTEXT as context,
	Group,
	type Party,
	type PersonId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerKey, People, ServerCommands, Things } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { ids, person, refused, targetPath, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { peoplePickerRows } from "../../../test/people-picker.ts";
import { ORGANIZATION, PRINCIPAL } from "../../../test/radius-stand-in.ts";
import { eventually } from "../../../test/until.ts";
import { accessUntil, type RadiusWorld, radiusWorld } from "./radius-world.ts";

let w: RadiusWorld;

beforeEach(async () => {
	w = await radiusWorld();
});

afterEach(() => w?.close());

it("enrolls a full roster as ordinary people without granting access or issuing sign-ins", async () => {
	const local = await person(w.t, { name: "bob@example.test" }, context);
	roster(ORGANIZATION, [
		member(PRINCIPAL, "Signed-in owner"),
		member("bob"),
		...Array.from({ length: 1_000 }, (_, i) => member(`member-${i}`, `Person ${i}`)),
	]);
	await w.signIn();
	const people = await peopleWith("Person 999");
	assert.equal(people.filter(({ name }) => name.startsWith("Person ")).length, 1_000);
	assert.equal(
		people.some(({ name }) => name === "Signed-in owner"),
		false,
	);
	const enrolled = people.find(({ name, person }) => name === "bob@example.test" && person !== local.person);
	assert.ok(enrolled, "a matching email does not link a local person");
	const bob = { kind: "person", person: enrolled.person } as const;
	const signIns = await w.t.host.get(SignIns, {}, context);
	assert.deepEqual((await signIns.rows.ofPersonByLastUse.page({ person: bob.person }, 1, context)).items, []);
	assert.equal(await accessOf(bob.person), null);
	await w.ownerAtPi(async (pi, ctx) => {
		await withTicks(pi, "share")!.setRole({ party: bob, role: "viewer" }, ctx);
		const people = await ctx.get(AllPeople, {});
		await refused(people.removePerson({ person: bob.person }, ctx), "invalid", "personPluginManaged");
		await refused(people.setOwner({ person: bob.person, owner: true }, ctx), "invalid", "personPluginManaged");
		await refused(people.revokeDirectAccess({ person: local.person }, ctx), "invalid", "personLocallyManaged");
	});
	await disconnect();
	assert.ok(await named(bob.person));
	// Exercise the real completion boundary, as a Radius participant provider would after verifying Bob with Radius.
	const signed = await signInEnrolled("bob");
	const principal = await signIns.verify(signed.issued.token, context);
	assert.ok(principal?.kind === "person");
	assert.equal(principal.person, bob.person);
	const answer = await accessOf(principal.person);
	assert.ok(answer);
	assert.ok(answer.ticks.includes("present"));
	assert.ok(!answer.ticks.includes("share"));
});

it("reuses a person across orgs and removes them only after the last enrolling org confirms removal", async () => {
	const local = await person(w.t, { name: "Local name" }, context);
	const flow = await w.t.host.get(SignInFlow, {}, context);
	await flow.identify({ provider: `radius:${w.radius.gateway}`, subject: "known", person: local.person }, context);
	roster(ORGANIZATION, [member("bob", "Bob"), member("ada", "Ada"), member("known", "Radius name")]);
	await w.signIn();
	const bob = await partyNamed("Bob");
	const ada = await partyNamed("Ada");
	await w.ownerAtPi(
		async (pi, ctx) => void (await withTicks(pi, "share")!.setRole({ party: bob, role: "viewer" }, ctx)),
	);
	const signed = await signInEnrolled("bob");

	const other = "org-2";
	roster(other, [member("bob", "Robert")]);
	await connectTo(other);
	assert.deepEqual(await partyNamed("Robert"), bob, "a rename in a second org keeps the person");
	assert.ok(await named(ada.person), "switching orgs does not remove a person");

	roster(ORGANIZATION, [member("new-a", "New in A")]);
	await connectTo(ORGANIZATION);
	await peopleWith("New in A");
	assert.equal(await named(ada.person), null, "A confirmed Ada was removed");
	assert.equal(
		(await named(local.person))?.name,
		"Local name",
		"the roster does not manage a previously linked Pi person",
	);
	assert.ok((await accessOf(bob.person))?.ticks.includes("present"), "B still enrolls Bob");

	roster(other, [member("new-b", "New in B")]);
	await connectTo(other);
	await peopleWith("New in B");
	assert.equal(await named(bob.person), null);
	assert.equal(await accessOf(bob.person), null);
	const signIns = await w.t.host.get(SignIns, {}, context);
	await eventually(
		() => signIns.verify(signed.issued.token, context),
		(principal) => principal === null,
	);
	assert.deepEqual(await signIn("bob"), { kind: "refused", reason: "unknown" });
});

it("keeps a synced person's group access and identity when an owner revokes their direct grants", async () => {
	groups(ORGANIZATION, [["eng", "Engineering"]]);
	roster(ORGANIZATION, [member("bob", "Bob", ["eng"])]);
	await w.signIn();
	const team = await groupNamed("Engineering");
	const bob = await partyNamed("Bob");
	await w.role(w.pi, team, "viewer");
	await w.role(w.pi, bob, "editor");
	const excluded = await w.workspace(ids.session("excluded"));
	await w.role(excluded, bob, "none");
	await w.ownerAtPi(async (_pi, ctx) => {
		const people = await ctx.get(AllPeople, {});
		await people.revokeDirectAccess({ person: bob.person }, ctx);
		await people.revokeDirectAccess({ person: bob.person }, ctx);
	});
	groups(ORGANIZATION, [["eng", "Product Engineering"]]);
	await connectTo(ORGANIZATION);
	assert.deepEqual(await groupNamed("Product Engineering"), team);
	assert.deepEqual(await partyNamed("Bob"), bob);
	const store = await thingsStore(w.t.host, context);
	assert.deepEqual(
		(await store.rolesOf(bob, context)).map(({ at, role }) => ({ at, role })),
		[{ at: excluded, role: "none" }],
		"revocation preserves the person's explicit exclusion",
	);
	assert.ok((await accessOf(bob.person))?.ticks.includes("present"), "the group still grants access");
});

it("keeps an enrolled person, skips one failed refresh and reports each run of repeated failures once", async (t) => {
	const advance = rosterClock(t);
	const errors = t.mock.method(console, "error");
	const reports = () =>
		errors.mock.calls
			.map(({ arguments: [line] }) => String(line))
			.filter((line) => line.includes("radius: people sync"));
	roster(ORGANIZATION, [member("bob", "Bob")]);
	await w.signIn();
	const bob = await partyNamed("Bob");

	const refused = { status: 503, body: { ok: true, members: [] } };
	w.radius.oauth.rosters.set(ORGANIZATION, refused);
	assert.deepEqual(await advance(), [60_000, 60_000], "a failed roster pass retries in one minute");
	assert.equal(reports().length, 0, "one failure is quiet");
	assert.ok(await named(bob.person));

	roster(ORGANIZATION, [member("bob", "Robert")]);
	assert.deepEqual(await advance(), [60_000, 300_000], "a successful roster pass goes back to five-minute polling");
	assert.deepEqual(await partyNamed("Robert"), bob, "the next refresh catches up");
	assert.equal(reports().length, 0);

	w.radius.oauth.rosters.set(ORGANIZATION, refused);
	await advance();
	assert.equal(reports().length, 0, "a successful refresh resets the failure count");
	assert.deepEqual(await advance(), [60_000, 60_000], "repeated roster failures still retry in one minute");
	assert.equal(reports().length, 1);
	assert.match(reports()[0]!, /Radius members request returned HTTP 503/);
	await advance();
	assert.equal(reports().length, 1, "further failures do not repeat the log");

	roster(ORGANIZATION, [member("bob", "Bob again")]);
	await advance();
	assert.deepEqual(await partyNamed("Bob again"), bob);
	w.radius.oauth.rosters.set(ORGANIZATION, {
		status: 200,
		body: { ok: true, members: [{ email: "private@example.test" }] },
	});
	await advance();
	assert.equal(reports().length, 1);
	await advance();
	assert.equal(reports().length, 2, "a new persistent failure is reported after recovery");
	assert.match(reports()[1]!, /Radius members response did not contain a valid roster/);
	assert.doesNotMatch(reports()[1]!, /private@example\.test/);
	assert.ok(await named(bob.person));
});

it("shares with Radius groups through the same picker as enrolled people, and follows membership changes", async () => {
	groups(ORGANIZATION, [
		["eng", "Engineering"],
		["@admins", "Admins"],
		["@members", "Members"],
		["empty", "Empty"],
	]);
	roster(ORGANIZATION, [
		member("bob", "Bob", ["eng", "@members"]),
		member("ada", "Ada", ["eng", "@admins", "@members"], "admin"),
	]);
	await w.signIn();
	const team = await groupNamed("Engineering");
	const address = targetPath([w.pi], { kind: "group", workspace: w.pi, group: team.group });
	const document = await fetch(`http://127.0.0.1:${w.t.port}${address}`);
	assert.equal(document.status, 200, "a fresh request to the synced group's page serves the app");
	await document.body?.cancel();
	const admins = await groupNamed("Admins");
	const members = await groupNamed("Members");
	await groupNamed("Empty");
	const bob = await partyNamed("Bob");
	const ada = await partyNamed("Ada");
	assert.equal(await accessOf(bob.person), null, "enrolling and syncing do not grant any access");
	await w.ownerAtPi(async (pi, ctx) => {
		const picks = await pickerRows();
		assert.ok(picks.some((row) => row.name === "Bob" && row.rosterPlugin === undefined));
		assert.equal(picks.find((row) => row.name === "Engineering")?.rosterPlugin, "pi.radius");
		const ref = await ctx.get(Group, { group: team.group });
		assert.equal(ref.addMember, undefined);
		assert.equal(ref.removeMember, undefined);
		assert.equal(ref.renameGroup, undefined);
		const roleGroup = await ctx.get(Group, { group: admins.group });
		const { rows } = await until(roleGroup.members, () => true, within("Radius role group", ctx));
		assert.deepEqual(
			rows.map(({ person }) => person),
			[ada.person],
			"built-in groups take their members from Radius like any other group",
		);
		const everyone = await ctx.get(Group, { group: members.group });
		const all = await until(everyone.members, () => true, within("Radius @members group", ctx));
		assert.deepEqual(
			new Set(all.rows.map(({ person }) => person)),
			new Set([bob.person, ada.person]),
			"@members holds everyone Radius lists in it",
		);
		await withTicks(pi, "share")!.setRole({ party: team, role: "viewer" }, ctx);
		await withTicks(pi, "share")!.setRole({ party: ada, role: "viewer" }, ctx);
	});
	assert.ok((await accessOf(bob.person))?.ticks.includes("present"));

	await disconnect();
	await eventually(
		() => accessOf(bob.person),
		(answer) => answer === null,
	);
	assert.ok((await accessOf(ada.person))?.ticks.includes("present"), "direct grants survive a Radius logout");
	const store = await thingsStore(w.t.host, context);
	assert.equal((await store.group(team.group, context))?.name, "Engineering", "disconnect retains the group");

	const other = "org-2";
	groups(other, [
		["eng", "Engineering"],
		["other", "Other team"],
	]);
	roster(other, [member("bob", "Bob", ["eng"])]);
	await connectTo(other);
	await groupNamed("Other team");
	const sameName = (await pickerRows()).filter(({ name }) => name === "Engineering");
	assert.equal(sameName.length, 1, "only the verified organization offers its Engineering group");
	assert.notDeepEqual(sameName[0]?.party, team);
	assert.equal(await accessOf(bob.person), null, "a different org does not get the original group's grant");

	groups(ORGANIZATION, [
		["eng", "Product Engineering"],
		["@admins", "Admins"],
	]);
	roster(ORGANIZATION, [member("bob", "Bob", ["eng"]), member("ada", "Ada")]);
	await connectTo(ORGANIZATION);
	assert.deepEqual(await groupNamed("Product Engineering"), team, "renaming a group keeps its identity");
	assert.ok((await accessOf(bob.person))?.ticks.includes("present"), "the original grant is effective again");
	roster(ORGANIZATION, [member("bob", "Bob"), member("ada", "Ada", ["eng"])]);
	groups(ORGANIZATION, [
		["eng", "Product"],
		["@admins", "Admins"],
	]);
	await connectTo(ORGANIZATION);
	assert.deepEqual(await groupNamed("Product"), team);
	assert.ok(await named(bob.person), "leaving a group does not remove a person");
	assert.equal(await accessOf(bob.person), null, "the former member loses the group's grant");
});

it("excludes the connecting account from group membership even if it was enrolled before", async () => {
	groups(ORGANIZATION, [["eng", "Engineering"]]);
	roster(ORGANIZATION, [member("bob", "Bob", ["eng"]), member("ada", "Ada", ["eng"])]);
	await w.signIn();
	const team = await groupNamed("Engineering");
	const bob = await partyNamed("Bob");
	const ada = await partyNamed("Ada");
	await w.role(w.pi, team, "viewer");
	assert.ok((await accessOf(bob.person))?.ticks.includes("present"));

	w.radius.oauth.principal = "bob";
	groups(ORGANIZATION, [["eng", "Product Engineering"]]);
	await connectTo(ORGANIZATION);
	assert.deepEqual(await groupNamed("Product Engineering"), team);
	assert.ok(await named(bob.person), "connecting as Bob does not remove his existing person");
	assert.equal(await accessOf(bob.person), null, "the connecting account does not keep a roster group's access");
	assert.ok((await accessOf(ada.person))?.ticks.includes("present"), "other members still have access");
});

it("retains group grants through a failed sync and drops them when Radius confirms group deletion", async (t) => {
	const advance = rosterClock(t);
	groups(ORGANIZATION, [["eng", "Engineering"]]);
	roster(ORGANIZATION, [member("bob", "Bob", ["eng"])]);
	await w.signIn();
	const team = await groupNamed("Engineering");
	const bob = await partyNamed("Bob");
	await w.ownerAtPi(
		async (pi, ctx) => void (await withTicks(pi, "share")!.setRole({ party: team, role: "viewer" }, ctx)),
	);
	assert.ok((await accessOf(bob.person))?.ticks.includes("present"));

	w.radius.oauth.groups.set(ORGANIZATION, { status: 200, body: { ok: true, groups: [null] } });
	await advance();
	const store = await thingsStore(w.t.host, context);
	assert.equal((await store.group(team.group, context))?.name, "Engineering");
	assert.equal(await accessOf(bob.person), null);

	groups(ORGANIZATION, [["eng", "Engineering"]]);
	w.radius.oauth.rosters.set(ORGANIZATION, {
		status: 200,
		body: { ok: true, members: [member("bob", "Bob", ["eng"]), { ...member("ada", "Ada"), groups: null }] },
	});
	await advance();
	await partyNamed("Ada");
	assert.equal((await store.group(team.group, context))?.name, "Engineering");
	assert.equal(await accessOf(bob.person), null, "valid people still enroll, but malformed membership grants nothing");

	groups(ORGANIZATION, [["next", "Next team"]]);
	roster(ORGANIZATION, [member("bob", "Bob")]);
	await connectTo(ORGANIZATION);
	await groupNamed("Next team");
	assert.equal(
		(await pickerRows()).some(({ name }) => name === "Engineering"),
		false,
	);
	groups(ORGANIZATION, [
		["eng", "Engineering"],
		["next", "Next team"],
	]);
	roster(ORGANIZATION, [member("bob", "Bob", ["eng"])]);
	await connectTo(ORGANIZATION);
	await groupNamed("Engineering");
	assert.equal(await accessOf(bob.person), null, "a deleted group's grant does not come back");
});

it("a malformed periodic roster quietly suspends group access even when Radius reports no groups", async (t) => {
	const advance = rosterClock(t);
	groups(ORGANIZATION, [["eng", "Engineering"]]);
	roster(ORGANIZATION, [member("bob", "Bob", ["eng"]), member("kim", "Kim")]);
	const access = await w.signIn();
	const team = await groupNamed("Engineering");
	const bob = await partyNamed("Bob");
	const kim = await partyNamed("Kim");
	await w.role(w.pi, team, "viewer");
	await w.role(w.pi, kim, "viewer");
	assert.ok((await accessOf(bob.person))?.ticks.includes("present"));
	const store = await thingsStore(w.t.host, context);
	const grants = await store.rolesOf(team, context);
	assert.equal(grants.length, 1);

	const errors = t.mock.method(console, "error");
	groups(ORGANIZATION, []);
	w.radius.oauth.rosters.set(ORGANIZATION, {
		status: 200,
		body: {
			ok: true,
			members: [member("bob", "Bob", ["eng"]), member("kim", "Kim"), { ...member("ada", "Ada"), groups: null }],
		},
	});
	await advance();
	await partyNamed("Ada");
	assert.equal(
		errors.mock.calls.some((call) => String(call.arguments[0]).includes("radius: groups sync")),
		false,
	);
	assert.deepEqual(await store.rolesOf(team, context), grants, "the group grant itself stays");
	await eventually(
		() => accessOf(bob.person),
		(answer) => answer === null,
	);
	await accessUntil(w.t, (current) => current === access, "same Radius connection");
	assert.ok((await accessOf(kim.person))?.ticks.includes("present"), "an unrelated direct grant survives");
	assert.equal((await store.group(team.group, context))?.name, "Engineering");
});

// Advance the Radius polls but leave the server's I/O and shorter waits on the real clock.
function rosterClock(t: TestContext): () => Promise<number[]> {
	const schedule = setTimeout;
	const cancel = clearTimeout;
	const timers = new Map<Parameters<typeof clearTimeout>[0], { delay: number; run: () => void }>();
	t.mock.method(globalThis, "setTimeout", (...args: Parameters<typeof setTimeout>) => {
		const timer = schedule(...args);
		const [run, delay, ...params] = args;
		if (delay === 60_000 || delay === 300_000) timers.set(timer, { delay, run: () => run(...params) });
		return timer;
	});
	t.mock.method(globalThis, "clearTimeout", (timer: Parameters<typeof clearTimeout>[0]) => {
		timers.delete(timer);
		cancel(timer);
	});
	const waiting = () =>
		eventually(
			() => [...timers],
			(pending) => pending.length === 2,
		);
	return async () => {
		// Both roster and machine refreshes must have finished, so we never advance a pass still in flight.
		for (const [timer, { run }] of await waiting()) {
			clearTimeout(timer);
			run();
		}
		return (await waiting()).map(([, { delay }]) => delay).sort((a, b) => a - b);
	};
}

function member(user_id: string, name?: string, groups: string[] = [], role = "member") {
	return {
		user_id,
		email: `${user_id}@example.test`,
		...(name === undefined ? {} : { display_name: name }),
		groups: groups.map((id) => ({ id })),
		role,
	};
}

function groups(organization: string, definitions: readonly [id: string, name: string][]): void {
	w.radius.oauth.groups.set(organization, {
		status: 200,
		body: { ok: true, groups: definitions.map(([id, name]) => ({ id, name })) },
	});
}

function pickerRows(name?: string) {
	return w.ownerAtPi((_pi, ctx) => peoplePickerRows(w.pi, name, ctx));
}

async function groupNamed(name: string): Promise<Extract<Party, { kind: "group" }>> {
	const party = (await pickerRows(name)).find((row) => row.name === name)?.party;
	assert.ok(party?.kind === "group");
	return party;
}

function roster(organization: string, members: readonly ReturnType<typeof member>[]): void {
	w.radius.oauth.rosters.set(organization, { status: 200, body: { ok: true, members } });
}

async function disconnect(): Promise<void> {
	const commands = await w.t.host.registry(ServerCommands, context);
	await commands.value.get("radius-logout")!.run(context);
	await accessUntil(w.t, (access) => access === undefined, "Radius disconnected");
}

async function connectTo(organization: string): Promise<void> {
	await disconnect();
	w.radius.oauth.organization = organization;
	await w.signIn();
}

async function peopleWith(name: string) {
	return w.ownerAtPi(async (_pi, ctx) => {
		const { list } = await ctx.get(AllPeople, {});
		return (await until(list, ({ rows }) => rows.some((row) => row.name === name), within("enrolled person", ctx)))
			.rows;
	});
}

async function partyNamed(name: string) {
	const found = (await peopleWith(name)).find((row) => row.name === name);
	assert.ok(found);
	return { kind: "person", person: found.person } as const;
}

async function named(person: PersonId) {
	return (await w.t.host.get(People, {}, context)).named({ person }, context);
}

async function accessOf(person: PersonId) {
	return (await w.t.host.get(Things, {}, context)).answerOf(
		{
			workspace: w.pi,
			thing: w.pi,
			callerKey: callerKey({ kind: "person", person, name: "" }),
		},
		context,
	);
}

async function signInEnrolled(subject: string) {
	// The people list updates before the sign-in flow commits its separate identity table.
	const signed = await eventually(
		() => signIn(subject),
		({ kind }) => kind === "signed-in",
	);
	assert.ok(signed.kind === "signed-in");
	return signed;
}

async function signIn(subject: string) {
	return (await w.t.host.get(SignInFlow, {}, context)).complete(
		{
			provider: `radius:${w.radius.gateway}`,
			subject,
			name: "Bob",
			makes: "none",
			label: "Radius",
			kind: "browser",
		},
		context,
	);
}
