// Page stand-ins' people lists (`src/api/v1/testing/page/people-objects.ts`, ERNDL-1738), each from the seed and live
// through its setter: a place's parties and a thing's (`usePeople`, `setPeople`), unavailable to a person not present;
// a place's invite links for a Share holder (`useInviteLinks`, `setInvites`), unavailable without Share; the archive
// paged by 50 with `more` recorded (`useArchived`, `setArchived`), for a person inert there too; the places the person
// has a role in under a place, with their nearest rung and path, filtered by kinds and by what they make
// (`useRolePlaces`); the pickers (`usePicker`: people and groups, or groups for an invite; `useAgentsPicker` over the
// seeded agents, searched, newest first or by folded name); the owners' lists (`useAllPeople`, `useAllGroups` with each
// group's place and count, `useAllInviteLinks` with each link's place), unavailable to anyone else; a person
// (`usePerson`: info and groups, Rename for themself) and a group (`Group`: info, members, the seed's ticks). The Pi's
// people and groups change live (`setPiPeople`, `setGroups`) in every list showing them; `Locate` places a party by its
// row of a place's Share list and a group at its home as itself (Pi's own id, never `PI_WORKSPACE`); a person the
// Pi's people don't have is no `Person`, the signed-in one neither, and their own row is who `Me` says they are (a
// seed naming them otherwise than `as` refused). Share's lists and the pickers take a place's id as given (`PI_WORKSPACE` refused, as the things layer's
// admissions look it up), the archive and `RolePlaces` resolve it; a thing's parties are seen from a place on its path
// only (ERNDL-1738 review, Opus and Astra).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	ArchivedList,
	type ArchivedRow,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	Group,
	type GroupMember,
	type KindName,
	type LinkRow,
	type PersonId,
	PI_WORKSPACE,
	type PiPersonRow,
	partyKey,
	type ShareRow,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, Place } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInGroup,
	type StandInPlace,
} from "@earendil-works/pi-roam/v1/testing/page";
import { useArchived, useHeld, useLocate, usePeople, usePerson, useRolePlaces } from "@earendil-works/pi-roam/v1/web";
import {
	useAgentsPicker,
	useAllGroups,
	useAllInviteLinks,
	useAllPeople,
	useInviteLinks,
	usePicker,
} from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { StandInRows } from "../src/api/v1/testing/page/sources.ts";
import { useMe } from "../src/things/people-page.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const docs = ids.workspace("docs");
const secret = ids.workspace("secret");
const plan = ids.thing("plan");
const anna = ids.person("anna");
const leo = ids.person("leo");
const PLACE = ids.kind("pi.test-places.place");
const PROJECT = ids.kind("pi.coding.project");
const crew = ids.group("crew");
const admins = ids.group("admins");

/** A person with a role as a Share row lists them. */
function shared(person: PersonId, name: string): ShareRow {
	const party = { kind: "person", person } as const;
	return {
		partyKey: partyKey(party),
		party,
		name,
		unnamed: false,
		role: "editor",
		extras: [],
		from: null,
		by: { kind: "system", as: "maker" },
		set: "editor",
		rowHere: true,
		opens: true,
		extrasHere: [],
		owner: false,
		elevation: null,
	};
}

/** An open invite link `invite` with note `note`. */
function link(invite: string, note: string): LinkRow {
	return {
		invite: invite as LinkRow["invite"],
		note,
		role: "editor",
		target: null,
		uses: 1,
		used: 0,
		group: null,
		expiresAt: 1 as EpochMs,
		by: { kind: "system", as: "owner" },
	};
}

/** Archived place number `n` below Team, archived at `n`. */
function archived(n: number): ArchivedRow {
	return {
		workspace: ids.workspace(`old-${n}`),
		kind: PLACE,
		name: `Old ${n}`,
		parent: team,
		archivedAt: n as EpochMs,
	};
}

/** A person of the Pi as All people lists them. */
function piPerson(person: PersonId, name: string, owner = false): PiPersonRow {
	return { person, name, owner, machineOwner: false, firstRole: null, roleCount: 0 };
}

/** Leo, a member of Crew. */
const LEO_IN_CREW: GroupMember = { person: leo, name: "Leo", source: { kind: "manual" }, removable: true };

/** Crew, managed by Team, with Leo; its members Anna may change. */
const CREW: StandInGroup = {
	info: { group: crew, name: "Crew", managedBy: { kind: "workspace", workspace: team } },
	members: [LEO_IN_CREW],
	ticks: ["change"],
};

/** Admins, a group no place manages (the owners'), with no one in it. */
const ADMINS: StandInGroup = {
	info: { group: admins, name: "Admins", managedBy: { kind: "people" } },
	members: [],
	ticks: ["change"],
};

/**
 * Pi (Anna's own role Editor) > Team (Anna with Share; Leo there; a link; Plan with Anna on it) > Docs, a project making
 * places; Secret, where Anna is none.
 */
const TREE: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	role: "editor",
	children: [
		{
			workspace: team,
			kind: PLACE,
			name: "Team",
			ticks: ["share"],
			people: [shared(leo, "Leo")],
			invites: [link("i1", "for Leo")],
			things: [
				{
					thing: plan,
					kind: ids.kind("pi.markdown-documents.document"),
					name: "Plan",
					ticks: ["read"],
					people: [shared(anna, "Anna")],
				},
			],
			children: [{ workspace: docs, kind: PROJECT, name: "Docs", makes: [PLACE] }],
		},
		{ workspace: secret, kind: PLACE, name: "Secret", ticks: "none" },
	],
};

/** What a whole or paged hold shows: its rows' names joined, or its state. */
function shown<R>(hold: { readonly kind: string; readonly rows?: readonly R[] }, name: (row: R) => string): string {
	return hold.kind === "ready" ? hold.rows!.map(name).join(",") || "none" : hold.kind;
}

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** A page on `TREE` as Anna (an owner when `owner`), with the Pi's people and groups. */
function opened(owner = false): Promise<PageStandIns> {
	return pageStandIns(
		{
			as: { person: anna, name: "Anna", owner },
			tree: TREE,
			people: [piPerson(anna, "Anna", owner), piPerson(leo, "Leo")],
			groups: [CREW],
		},
		context,
	);
}

/** Waits until the page shows `text`. */
function shows(text: string): Promise<unknown> {
	return waitFor(() => assert.equal(document.querySelector("[data-shown]")?.textContent, text));
}

describe("page stand-ins: the people lists", () => {
	it("lists a place's parties and a thing's, live, and denies a person not present", async () => {
		page = await opened();
		function People({ workspace }: { readonly workspace: WorkspaceId }) {
			const place = usePeople(workspace);
			const thing = usePeople(team, { thing: plan });
			return <p data-shown="">{`${shown(place, (row) => row.name)} | ${shown(thing, (row) => row.name)}`}</p>;
		}
		page.render(<People workspace={team} />);
		await shows("Leo | Anna");
		page.behavior.setPeople(team, [shared(leo, "Leo"), shared(anna, "Anna")]);
		// By key, as the things layer keys them.
		await shows("Anna,Leo | Anna");
		page.behavior.setPeople(plan, []);
		await shows("Anna,Leo | none");
		page.render(<People workspace={secret} />);
		await shows("unavailable | none");
		assert.deepEqual(page.errors, []);
	});

	it("lists a place's invite links for a Share holder, live, and denies them without Share", async () => {
		page = await opened();
		function Links({ workspace }: { readonly workspace: WorkspaceId }) {
			return <p data-shown="">{shown(useInviteLinks(workspace), (row) => row.note)}</p>;
		}
		page.render(<Links workspace={team} />);
		await shows("for Leo");
		page.behavior.setInvites(team, [link("i1", "for Leo"), link("i2", "for Kim")]);
		await shows("for Leo,for Kim");
		page.behavior.setTicks(team, []);
		await shows("unavailable");
		assert.deepEqual(page.errors, []);
	});

	it("pages the archive by 50, the newest archived first, `more` recorded; for a person inert there too", async () => {
		page = await opened();
		const rows = Array.from({ length: 60 }, (_, n) => archived(n + 1));
		page.behavior.setArchived(team, rows);
		let more: (() => Promise<null>) | undefined;
		function Archive() {
			const hold = useArchived(team);
			more = hold.kind === "ready" ? () => hold.more(context) : undefined;
			return (
				<p data-shown="">
					{hold.kind === "ready" ? `${hold.rows.length} ${hold.rows[0]?.name} ${hold.moreAfter}` : hold.kind}
				</p>
			);
		}
		page.render(<Archive />);
		await shows("50 Old 60 true");
		await more!();
		await shows("60 Old 60 false");
		assert.deepEqual(
			page.log.calls.filter(({ method }) => method === "more").map(({ contract }) => contract),
			[ArchivedList.name],
		);
		page.behavior.setTicks(team, "inert");
		page.behavior.setArchived(team, [archived(1)]);
		await shows("1 Old 1 false");
		assert.deepEqual(page.errors, []);
	});

	it("lists the places the person has a role in under a place, with their rung and path, the containers and what they make", async () => {
		// Place holds workspaces; Docs' project kind is no registered workspace kind here: no container.
		page = await pageStandIns(
			{
				as: { person: anna, name: "Anna" },
				tree: TREE,
				people: [piPerson(anna, "Anna"), piPerson(leo, "Leo")],
				groups: [CREW],
				workspaceKinds: [Place],
			},
			context,
		);
		function Places({
			containers,
			makes,
		}: {
			readonly containers?: true;
			readonly makes?: { readonly name: KindName };
		}) {
			const hold = useRolePlaces(pi, {
				...(containers === undefined ? {} : { containers }),
				...(makes === undefined ? {} : { makes }),
			});
			return (
				<p data-shown="">
					{shown(hold, (row) => `${row.name}:${row.role}:${row.path.map((step) => step.name).join("/")}`)}
				</p>
			);
		}
		page.render(<Places />);
		// Secret left out: Anna is none there.
		await shows("Docs:editor:Root/Team/Docs,Root:editor:Root,Team:editor:Root/Team");
		page.render(<Places containers />);
		await shows("Root:editor:Root,Team:editor:Root/Team");
		page.render(<Places makes={{ name: PLACE }} />);
		await shows("Docs:editor:Root/Team/Docs");
		assert.deepEqual(page.errors, []);
	});

	it("offers people and groups, groups alone for an invite, for a Share holder; the seeded agents, searched", async () => {
		page = await pageStandIns(
			{
				tree: TREE,
				people: [piPerson(anna, "Anna"), piPerson(leo, "Leo")],
				groups: [CREW],
				agents: [
					{ session: ids.session("older"), name: "Bravo", touchedAt: 1 },
					{ session: ids.session("newer"), name: "Alpha", touchedAt: 2 },
				],
			},
			context,
		);
		let query = "";
		function Pickers() {
			const people = usePicker(team, { purpose: "people" });
			const groups = usePicker(team, { purpose: "inviteGroup" });
			const agents = useAgentsPicker(team, { query });
			return (
				<p data-shown="">
					{`${shown(people, (row) => row.name)} | ${shown(groups, (row) => row.name)} | ${shown(agents, (row) => row.name)}`}
				</p>
			);
		}
		page.render(<Pickers />);
		// By key: groups' keys before people's.
		// The agents newest first; searched, by folded name.
		await shows("Crew,Anna,Leo | Crew | Alpha,Bravo");
		query = "br";
		page.render(<Pickers />);
		await shows("Crew,Anna,Leo | Crew | Bravo");
		assert.deepEqual(
			page.log.calls.map(({ method, args }) => ({ method, args })),
			[
				{ method: "search", args: { query: "" } },
				{ method: "search", args: { query: "br" } },
			],
		);
		assert.deepEqual(page.errors, []);
	});

	// M2b recheck (Astra must 6): the searched input was keyed by the screen alone (two workspaces' pickers on one
	// screen shared it), and every query's rows were kept for the page's life, computed again at every change.
	it("searches each workspace's agents apart on one screen, keeping no query's rows after its list", async (t) => {
		const other = ids.workspace("other");
		page = await pageStandIns(
			{
				tree: {
					...TREE,
					children: [...(TREE.children ?? []), { workspace: other, kind: PLACE, name: "Other", ticks: ["share"] }],
				},
				agents: [
					{ session: ids.session("a"), name: "Alpha", touchedAt: 1 },
					{ session: ids.session("b"), name: "Bravo", touchedAt: 2 },
				],
			},
			context,
		);
		const set = t.mock.method(StandInRows.prototype, "set");
		const renamed = (name: string) => {
			const before = set.mock.callCount();
			page!.behavior.rename(team, name);
			return set.mock.callCount() - before;
		};
		const baseline = renamed("Team 1");
		let queries: readonly [string, string | undefined] = ["al", undefined];
		function Agents({ at, query }: { readonly at: WorkspaceId; readonly query: string }) {
			return <span data-agents={at}>{shown(useAgentsPicker(at, { query }), (row) => row.name)}</span>;
		}
		function Pickers() {
			const [here, there] = queries;
			return (
				<p data-shown="">
					<Agents at={team} query={here} />
					{there === undefined ? null : <Agents at={other} query={there} />}
				</p>
			);
		}
		page.render(<Pickers />);
		await shows("Alpha");
		queries = ["al", "br"];
		page.render(<Pickers />);
		await shows("AlphaBravo");
		for (const query of ["a", "al", "alp", "alph", "b", "br", "bra"]) {
			queries = [query, "br"];
			page.render(<Pickers />);
			await waitFor(() =>
				assert.equal(
					document.querySelector(`[data-agents="${team}"]`)?.textContent,
					query[0] === "a" ? "Alpha" : "Bravo",
				),
			);
		}
		assert.equal(renamed("Team 2"), baseline, "the searches' rows, computed again at a rename");
	});

	it("lists the Pi's people, groups and invite links for an owner, and denies them to anyone else", async () => {
		page = await opened(true);
		function Pi() {
			const people = useAllPeople();
			const groups = useAllGroups();
			const links = useAllInviteLinks();
			return (
				<p data-shown="">
					{`${shown(people, (row) => row.name)} | ${shown(groups, (row) => `${row.name}@${row.place}:${row.members}`)} | ${shown(links, (row) => `${row.link.note}@${row.place}`)}`}
				</p>
			);
		}
		page.render(<Pi />);
		await shows("Anna,Leo | Crew@Team:1 | for Leo@Team");
		page.behavior.setInvites(docs, [link("i3", "docs")]);
		await shows("Anna,Leo | Crew@Team:1 | for Leo@Team,docs@Docs");
		await page.close(context);
		page = await opened(false);
		page.render(<Pi />);
		await shows("unavailable | unavailable | unavailable");
		assert.deepEqual(page.errors, []);
	});

	it("shows a person with their groups, Rename for themself, and a group with its members and the seed's ticks", async () => {
		page = await opened();
		function Who({ person }: { readonly person: PersonId }) {
			const held = usePerson(person, PERSON);
			const group = useHeld(Group, { group: crew }, GROUP);
			if (held.kind !== "ready" || group.kind !== "ready")
				return <p data-shown="">{`${held.kind} ${group.kind}`}</p>;
			const { info, groups } = held.held.data;
			return (
				<p data-shown="">
					{`${info.name} ${groups.rows.map((row) => `${row.name}@${row.home}`).join(",") || "no groups"} ${held.held.can.rename === undefined ? "" : "rename"} | ${group.held.data.info.name}: ${group.held.data.members.rows.map((row) => row.name).join(",")} ${group.held.can.change === undefined ? "" : "change"}`}
				</p>
			);
		}
		page.render(<Who person={anna} />);
		await shows("Anna no groups rename | Crew: Leo change");
		assert.deepEqual(page.errors, []);
	});

	it("shows an owner another person of the Pi, and denies them to anyone else", async () => {
		page = await opened(true);
		function Who() {
			const held = usePerson(leo, PERSON);
			return (
				<p data-shown="">
					{held.kind === "ready"
						? `${held.held.data.info.name} ${held.held.data.groups.rows.map((row) => `${row.name}@${row.home}`).join(",")} ${held.held.can.rename === undefined ? "" : "rename"}`
						: held.kind}
				</p>
			);
		}
		page.render(<Who />);
		await shows(`Leo Crew@${team} `);
		await page.close(context);
		page = await opened(false);
		page.render(<Who />);
		await shows("unavailable");
		assert.deepEqual(page.errors, []);
	});
});

describe("page stand-ins: the Pi's people and groups, live", () => {
	it("is no Person without a row of the Pi's people, the signed-in person neither; their row is who Me says, live", async () => {
		page = await pageStandIns({ as: { person: anna, name: "Anna" }, tree: TREE, people: [] }, context);
		function Who() {
			const me = useMe();
			const held = usePerson(anna, INFO);
			const everyone = useAllPeople();
			const name = me?.kind === "person" ? `${me.name}${me.owner ? " (owner)" : ""}` : "none";
			const person =
				held.kind === "ready"
					? `${held.held.data.info.name}${held.held.can.rename === undefined ? "" : " rename"}`
					: held.kind;
			return <p data-shown="">{`${name} | ${person} | ${shown(everyone, (row) => row.name)}`}</p>;
		}
		page.render(<Who />);
		await shows("Anna | unavailable | unavailable");
		page.behavior.setPiPeople([piPerson(anna, "Anna", true), piPerson(leo, "Leo")]);
		await shows("Anna (owner) | Anna rename | Anna,Leo");
		page.behavior.setPiPeople([piPerson(anna, "Ann"), piPerson(leo, "Leo")]);
		await shows("Ann | Ann rename | unavailable");
		assert.deepEqual(page.errors, []);
	});

	it("refuses a seed naming the signed-in person otherwise than `as` does", async () => {
		await assert.rejects(
			pageStandIns({ as: { person: anna, name: "Anna", owner: true }, people: [piPerson(anna, "Anna")] }, context),
			/`as` signs in Anna \(an owner\), the Pi's `people` name them Anna \(no owner\)/,
		);
	});

	it("follows the Pi's groups in every list showing them, and denies a group gone", async () => {
		page = await opened(true);
		function Groups() {
			const all = useAllGroups();
			const picker = usePicker(team, { purpose: "inviteGroup" });
			const leos = usePerson(leo, GROUPS);
			const group = useHeld(Group, { group: crew }, GROUP);
			const ofLeo =
				leos.kind === "ready" ? leos.held.data.groups.rows.map((row) => row.name).join(",") || "none" : leos.kind;
			const crewShown =
				group.kind === "ready"
					? `${group.held.data.info.name}: ${group.held.data.members.rows.map((row) => row.name).join(",") || "none"}`
					: group.kind;
			return (
				<p data-shown="">
					{`${shown(all, (row) => `${row.name}:${row.members}`)} | ${shown(picker, (row) => row.name)} | ${ofLeo} | ${crewShown}`}
				</p>
			);
		}
		page.render(<Groups />);
		await shows("Crew:1 | Crew | Crew | Crew: Leo");
		const anneInCrew: GroupMember = { person: anna, name: "Anna", source: { kind: "manual" }, removable: true };
		page.behavior.setGroups([
			{ ...CREW, info: { ...CREW.info, name: "Children" }, members: [anneInCrew, LEO_IN_CREW] },
		]);
		await shows("Children:2 | Children | Children | Children: Anna,Leo");
		page.behavior.setGroups([]);
		await shows("none | none | none | unavailable");
		assert.deepEqual(page.errors, []);
	});

	it("locates a party by its row of a place's Share list and a group at its home as itself, live; no one else", async () => {
		page = await opened();
		function Located() {
			const answer = (located: ReturnType<typeof useLocate>) =>
				located.kind !== "ready"
					? located.kind
					: located.placement === "people"
						? `people ${located.row.name}`
						: located.placement === "group"
							? `group ${located.row.name}`
							: located.placement;
			const leoHere = useLocate({ kind: "person", workspace: team, person: leo });
			const annaHere = useLocate({ kind: "person", workspace: team, person: anna });
			const crewHome = useLocate({ kind: "group", workspace: team, group: crew });
			const crewElsewhere = useLocate({ kind: "group", workspace: docs, group: crew });
			return <p data-shown="">{[leoHere, annaHere, crewHome, crewElsewhere].map(answer).join(" | ")}</p>;
		}
		page.render(<Located />);
		await shows("people Leo | unavailable | group Crew | unavailable");
		page.behavior.setPeople(team, [shared(leo, "Leo"), shared(anna, "Anna")]);
		await shows("people Leo | people Anna | group Crew | unavailable");
		assert.deepEqual(page.errors, []);
	});

	// Locate takes its workspace as given, as the things layer does
	// (`test/things/locate.test.ts`, "denies a group asked at the empty workspace marker"), so a page asking at the
	// marker by mistake fails here as it would in production.
	it("places a group no place manages at Pi's own id, never at the empty workspace marker", async () => {
		page = await pageStandIns(
			{ as: { person: anna, name: "Anna", owner: true }, tree: TREE, groups: [CREW, ADMINS] },
			context,
		);
		const answer = (located: ReturnType<typeof useLocate>) =>
			located.kind === "ready" && located.placement === "group" ? `group ${located.row.name}` : located.kind;
		function Located() {
			const atPi = useLocate({ kind: "group", workspace: pi, group: admins });
			const atMarker = useLocate({ kind: "group", workspace: PI_WORKSPACE, group: admins });
			return <p data-shown="">{`${answer(atPi)} | ${answer(atMarker)}`}</p>;
		}
		page.render(<Located />);
		await shows("group Admins | unavailable");
		assert.deepEqual(page.errors, []);
	});

	it("takes a place's id as given in Share's lists and the pickers, and resolves Pi's for the archive and RolePlaces", async () => {
		page = await pageStandIns({ tree: TREE }, context);
		function AtPi() {
			const at = PI_WORKSPACE;
			const literal = [
				usePeople(at),
				useInviteLinks(at),
				usePicker(at, { purpose: "people" }),
				useAgentsPicker(at, { query: "" }),
			].map((hold) => hold.kind);
			const resolved = [useArchived(at), useRolePlaces(at, {})].map((hold) => hold.kind);
			return <p data-shown="">{`${literal.join(",")} | ${resolved.join(",")}`}</p>;
		}
		page.render(<AtPi />);
		await shows("unavailable,unavailable,unavailable,unavailable | ready,ready");
		assert.deepEqual(page.errors, []);
	});

	it("shows a thing's parties from a place on its path only", async () => {
		page = await opened();
		const other = ids.workspace("other");
		page.behavior.addChild(pi, { workspace: other, kind: PLACE, name: "Other" });
		function Parties() {
			const below = usePeople(docs, { thing: plan });
			const beside = usePeople(other, { thing: plan });
			return <p data-shown="">{`${shown(below, (row) => row.name)} | ${shown(beside, (row) => row.name)}`}</p>;
		}
		page.render(<Parties />);
		// Plan lives in Team: seen from Docs below it, not from Other beside it.
		await shows("Anna | none");
		assert.deepEqual(page.errors, []);
	});

	// Astra, ERNDL-1738 recheck: the admission carried the group's info, so a rename changed it and the object was made
	// again: the rename's own call failed (its admission changed) and a member's add still out was cut off.
	describe("a group renamed while held", () => {
		const kids = ids.group("kids");
		const KIDS: StandInGroup = {
			info: { group: kids, name: "Kids", managedBy: { kind: "people" } },
			members: [],
			ticks: ["change"],
		};
		const RENAMED: StandInGroup = { ...KIDS, info: { ...KIDS.info, name: "Children" } };

		it("answers the rename that renamed it", async () => {
			page = await pageStandIns(
				{
					groups: [KIDS],
					answers: () => {
						page!.behavior.setGroups([RENAMED]);
						return null;
					},
				},
				context,
			);
			await page.host.root(async (ctx) => {
				const ref = await ctx.get(Group, { group: kids });
				(await ref.info.watch(ctx)).start(async () => {});
				const renamed = await ref.renameGroup!({ name: "Children" }, ctx).catch((error: unknown) => String(error));
				assert.equal(renamed, null, "the rename answered");
				await until(ref.info, (info) => info.name === "Children", ctx);
			}, context);
			assert.deepEqual(page.errors, []);
		});

		it("keeps a member's add still out, and its members' list as it was", async () => {
			const asked = Promise.withResolvers<void>();
			const answer = Promise.withResolvers<null>();
			page = await pageStandIns(
				{
					groups: [KIDS],
					answers: () => {
						asked.resolve();
						return answer.promise;
					},
				},
				context,
			);
			await page.host.root(async (ctx) => {
				const ref = await ctx.get(Group, { group: kids });
				(await ref.info.watch(ctx)).start(async () => {});
				(await ref.members.watch(ctx)).start(async () => {});
				const members = await until(ref.members, (list) => list !== undefined, ctx);
				const add = ref.addMember!({ person: leo }, ctx).catch((error: unknown) => String(error));
				await asked.promise;
				page!.behavior.setGroups([RENAMED]);
				await until(ref.info, (info) => info.name === "Children", ctx);
				answer.resolve(null);
				assert.equal(await add, null, "the add answered, not cut off");
				assert.ok(ref.members.value === members, "the same members' list");
			}, context);
			assert.deepEqual(page.errors, []);
		});

		// Opus, ERNDL-1738 recheck: a group gone made up an info no row had (its holders, denied in the same change, never
		// read it): what they see, only its row's name.
		it("tells no info no row had when it goes", async () => {
			page = await pageStandIns({ groups: [KIDS] }, context);
			await page.host.root(async (ctx) => {
				const ref = await ctx.get(Group, { group: kids });
				const names: string[] = [];
				(await ref.info.watch(ctx)).start(async () => {
					if (ref.info.value !== undefined) names.push(ref.info.value.name);
				});
				await until(ref.info, (info) => info.name === "Kids", ctx);
				page!.behavior.setGroups([]);
				await until(ref.state, (state) => state.kind === "failed", ctx);
				assert.deepEqual(
					names.filter((name) => name !== "Kids"),
					[],
					"only the name a row had",
				);
			}, context);
			assert.deepEqual(page.errors, []);
		});
	});
});

/** What a person's reader reads: their info and groups; their info alone; their groups alone. */
const PERSON = ["info", "groups"] as const;
const INFO = ["info"] as const;
const GROUPS = ["groups"] as const;

/** What a group's reader reads: its info and members. */
const GROUP = ["info", "members"] as const;
