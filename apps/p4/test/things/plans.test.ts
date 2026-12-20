// The plans of the things store's named queries (testing.md rule 6), as SQLite runs them: each read (its first page and
// the page after a bookmark) searches the index its comment names, or the key, with no temporary B-tree; the reads of
// the writes that look rows up (an unlink that removes the thing, the cleanup by source, a tick set, an invite made and
// a guest's redemption, a link's revoke with its people, a workspace's removal, a move and its report) search an index
// too. An archive or cut with no departing requests makes two indexed probes in all, not two per workspace. No table of
// the store is read whole (what is due after a commit is Chord's persisted jobs); the activation pass pages a kind's
// rows not settled through index `pending_runs`. The document store's queries are checked in its plugin's tests
// (`plugins/markdown-documents/test/plans.test.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	epochNow,
	epochPlus,
	method,
	NO_TIME,
	obj,
	openStore,
	type P4Principal,
	plugin,
	Question,
	Server,
	type Source,
	sessionOf,
	sqliteBackend,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { People, thingServer } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { AskElevation } from "../../src/things/request-elevation.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { FILE, KEEPER, RUNTIME_WITH_CONFIG as RUNTIME, resetKept } from "./kept-kinds.ts";
import { BOARD, Board, SPACES, TestArea, TestSession } from "./kinds.ts";
import { assertPlans, first, pages, type Read, recorded } from "./plans.ts";
import { THINGS } from "./world.ts";

/** A kind whose things run something: the store's pass reads its rows not settled as it goes live. */
const Planned = plugin("test").thing("planned-runs", {
	version: 1,
	input: obj({}),
	methods: { ping: method() },
	ticks: { use: { label: { namespace: "test", key: "use", params: [] }, gives: ["ping"] } },
});

/** Its plugin: what a thing runs is fixed; nothing to recover. */
const RUNS = {
	name: "p4-test-planned-runs",
	facet: defineFacet((host) =>
		thingServer(host, Planned, {
			policy: {
				restrict: {
					runs: {
						prepared: obj({}),
						prepare: async () => ({}),
						runsOf: () => ({ kind: "url", url: "https://a.test/" }),
						recover: async () => {},
					},
				},
			},
			implement: () => ({ ping: async () => null }),
		}),
	),
};

describe("the plans of the things store's queries", () => {
	it("search their index or the key, and never sort", async () => {
		const recording = recorded(/things\.store:/);
		const { database, ever, plan, plansOf, reads, runs, unrecorded } = recording;
		const store = await openStore(sqliteBackend(new NodeSqliteDatabase(database)), context);
		const host = createHost<P4Principal>({
			address: Server(),
			principal: { kind: "server" },
			store,
			onError: (e) => assert.fail(e.kind),
		});
		try {
			await host.load([THINGS, RUNTIME, BOARD, SPACES, RUNS], context);
			const things = await host.get(ThingsStore, {}, context);
			const by: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
			const pi = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
			const area = (name: string, parent: WorkspaceId) =>
				things.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by }, context);
			const team = await area("team", pi);
			await area("other", pi);
			const ann = await things.createPerson({ name: "Ann", madeBy: by }, context);
			await things.createPerson({ name: "Ben", madeBy: by }, context);
			const group = await things.makeGroup({ name: "g", managedBy: { kind: "people" } }, context);
			await things.addToGroup({ group, person: ann, source: by }, context);
			const ben = await things.createPerson({ name: "Ben", madeBy: { kind: "person", person: ann } }, context);
			await things.addToGroup({ group, person: ben, source: { kind: "person", person: ann } }, context);
			const idList: ThingId[] = [];
			for (const workspace of [team, team, pi, pi]) {
				idList.push(
					await things.make(
						{ kind: Board.name, name: "b", workspace, input: {}, by: { kind: "person", person: ann } },
						context,
					),
				);
			}
			for (const party of [
				{ kind: "person", person: ann },
				{ kind: "group", group },
			] as const) {
				await things.setRole({ workspace: team, party, role: "editor", source: by, by: by }, context);
			}
			await things.setSwitch({ workspace: team, item: { kind: "thing", thing: idList[2]! }, shown: false }, context);
			await things.setSwitch({ workspace: team, item: { kind: "thing", thing: idList[3]! }, shown: true }, context);
			// Second rows, so the multi-row queries below read a next page too: a row on one thing, Ann given a role in
			// a second workspace and put into a second group.
			const other = (await things.workspaces.children.page({ parent: pi }, 10, context)).items.find(
				({ name }) => name === "other",
			)!.workspace;
			await things.setRole(
				{
					workspace: team,
					thing: idList[0]!,
					party: { kind: "person", person: ann },
					role: "viewer",
					source: by,
					by,
				},
				context,
			);
			await things.setRole(
				{ workspace: other, party: { kind: "person", person: ann }, role: "editor", source: by, by: by },
				context,
			);
			const second = await things.makeGroup({ name: "h", managedBy: { kind: "people" } }, context);
			await things.addToGroup({ group: second, person: ann, source: by }, context);
			// Elevations: Ann's at two places, a group's beside hers at one, so both reads page; one with an end, so the
			// store's timer reads its nearest end (index `by_until`).
			await things.elevate({ workspace: team, party: { kind: "person", person: ann }, until: NO_TIME, by }, context);
			await things.elevate(
				{ workspace: other, party: { kind: "person", person: ann }, until: NO_TIME, by },
				context,
			);
			await things.elevate(
				{ workspace: team, party: { kind: "group", group }, until: epochPlus(epochNow(), 3_600_000), by },
				context,
			);
			const people = await host.get(People, {}, context);
			await things.setDefaultApp({ app: ids.view("test.home") }, context);
			const T = "pi.things.store:pi.things";
			const requestFields = {
				workspace: team,
				by,
				type: Question.name,
				input: { question: "Proceed?" },
				why: "Review",
				key: "review",
				to: [ann],
			};
			const { request } = await things.raise(requestFields, context);
			resetKept();
			for (const key of ["a", "b"])
				await things.make(
					{
						kind: Board.name,
						name: key,
						key,
						workspace: pi,
						by,
						input: {},
						kept: { keeper: KEEPER, file: FILE, layer: "pi", generation: 1 },
					},
					context,
				);
			const cases: readonly (readonly [string, readonly Read[], string | undefined])[] = [
				["kept.ofKeeper", pages(things.kept.ofKeeper, { keeper: KEEPER, file: FILE }), `${T}.things:by_keeper`],
				["pi.things.one", first(things.things.one, { thing: idList[0]! }), undefined],
				["things.ofIds", pages(things.things.ofIds, { things: [idList[0]!, idList[1]!, "none"] }), undefined],
				[
					"things.ofMaker",
					pages(things.things.ofMaker, { sourceKey: `person/${ann}`, kind: Board.name }),
					`${T}.things:by_maker`,
				],
				["workspaces.one", first(things.workspaces.one, { workspace: team }), undefined],
				["workspaces.children", pages(things.workspaces.children, { parent: pi }), `${T}.workspaces:children`],
				["workspaces.ofKind", first(things.workspaces.ofKind, { kind: TestArea.name }), `${T}.workspaces:by_name`],
				["places.one", first(things.places.one, { thing: idList[0]! }), undefined],
				["places.here", pages(things.places.here, { workspace: team }), `${T}.places:by_workspace`],
				["roles.at", pages(things.roles.at, { at: team }), undefined],
				["roles.ofParty", pages(things.roles.ofParty, { partyKey: `person/${ann}` }), `${T}.roles:archived_party`],
				["elevations.at", pages(things.elevations.at, { at: team }), undefined],
				[
					"elevations.ofParty",
					pages(things.elevations.ofParty, { partyKey: `person/${ann}` }),
					`${T}.elevations:archived_party`,
				],
				["switches.here", pages(things.switches.here, { workspace: team }), undefined],
				["persons.one", first(things.persons.one, { person: ann }), undefined],
				["persons.owners", first(things.persons.owners, {}), `${T}.persons:by_owner`],
				["personNames.ofIds", pages(things.personNames.ofIds, { persons: [ann, ben, "none"] }), undefined],
				["People.persons.ofIds", pages(people.persons.ofIds, { persons: [ann, ben] }), undefined],
				["groups.one", first(things.groups.one, { group }), undefined],
				["groups.ofIds", pages(things.groups.ofIds, { groups: [group, second, "none"] }), undefined],
				[
					"groupMembers.ofPerson",
					pages(things.groupMembers.ofPerson, { person: ann }),
					`${T}.group-members:by_person`,
				],
				["groupMembers.one", first(things.groupMembers.one, { group, person: ann }), undefined],
				// Astra, ERNDL-1273 round 1: `Person.groups`' read, its first page and a bookmark.
				[
					"personGroups.ofPerson",
					pages(things.personGroups.ofPerson, { person: ann }),
					`${T}.group-members:by_person`,
				],
				["home.one", first(things.home.one, {}), undefined],
				[
					"inboxChanges.latest",
					first(things.inboxChanges.latest, { person: ann }),
					`${T}.request-addressees:by_revision`,
				],
				["inboxCount", [() => things.inboxCount({ person: ben }, context)], `${T}.request-addressees:by_inbox`],
				["requestHeads.one", first(things.requestHeads.one, { request }), undefined],
				["requestOutcomes.one", first(things.requestOutcomes.one, { request }), undefined],
				["requestRecipients.one", first(things.requestRecipients.one, { request, person: ann }), undefined],
				[
					"inboxPage",
					[() => things.inboxPage({ person: ben, closed: false, limit: 1 }, context)],
					`${T}.request-addressees:by_inbox`,
				],
			];
			await assertPlans(recording, cases);
			const askingSession = sessionOf(
				await things.makeWorkspace(
					{
						kind: TestSession.name,
						workspace: team,
						name: "Asking session",
						input: {},
						by,
					},
					context,
				),
			);
			for (const [index, closed] of [true, true, false, false].entries()) {
				const raised = await things.raise(
					{
						...requestFields,
						by: { kind: "agent", session: askingSession },
						key: `session-plan-${index}`,
					},
					context,
				);
				if (closed)
					await things.answerRequest({ request: raised.request, person: ann, answer: { text: "Yes" } }, context);
			}
			const sessionPage = (closed: boolean, after?: string) =>
				things.sessionRequestPage(
					{ session: askingSession, page: { closed, limit: 1, ...(after === undefined ? {} : { after }) } },
					context,
				);
			for (const closed of [false, true]) {
				let after: string | undefined;
				for (const firstPage of [true, false]) {
					reads.clear();
					const page = await sessionPage(closed, after);
					if (firstPage) assert.ok(page.next);
					after = page.next;
					// The deadline job can read the requests' deadline and retention heads in the same interval.
					const statements = [...reads].filter(
						(sql) => sql.includes(`"${T}.requests"`) && sql.includes('t."session" = ?'),
					);
					assert.equal(statements.length, 1, "one bounded read for a page of session requests");
					const steps = plan(statements[0]!);
					assert.ok(
						steps.some((step) => step.includes(`${T}.requests:by_session`)),
						steps.join(" | "),
					);
					assert.ok(!steps.some((step) => step.includes("TEMP B-TREE")), steps.join(" | "));
				}
			}
			// The deadline loop reads both heads as the store goes live, before any requests are raised.
			for (const [order, index] of [
				["expiresAt", "by_deadline"],
				["closedAt", "by_closed"],
			] as const) {
				const head = [...ever].find(
					(sql) => sql.includes(`"${T}.requests"`) && sql.includes(`ORDER BY t."${order}" ASC`),
				);
				assert.ok(head, `query for request head ordered by ${order}`);
				const steps = plan(head);
				assert.ok(
					steps.some((step) => step.includes(`${T}.requests:${index}`)),
					steps.join(" | "),
				);
				assert.ok(!steps.some((step) => step.includes("TEMP B-TREE")), steps.join(" | "));
			}
			const retryPlans = await plansOf(() => things.raise(requestFields, context));
			assert.ok(
				retryPlans.some(
					(steps) =>
						steps.some((step) => step.includes(`${T}.requests:by_request_key`)) &&
						!steps.some((step) => step.includes("TEMP B-TREE")),
				),
				retryPlans.flat().join(" | "),
			);
			// An elevation ask: its invocation's receipt and its renewal (the session's last approval) by their keys, and
			// the pending one a second invocation joins (index `by_open_key`), never a sort.
			const elevationAsk = {
				session: askingSession,
				ask: {
					type: AskElevation.name,
					workspace: team,
					input: {},
					why: "Review",
					origin: { conversation: "1", toolCall: "elevation" },
					invocation: "1",
				},
			};
			const firstElevation = await plansOf(() => things.raiseSessionRequest(elevationAsk, context));
			assert.ok(
				firstElevation.some(
					(steps) =>
						steps.some((step) => step.includes(`${T}.elevation-approvals USING PRIMARY KEY`)) &&
						!steps.some((step) => step.includes("TEMP B-TREE")),
				),
				firstElevation.flat().join(" | "),
			);
			const joinElevation = await plansOf(() =>
				things.raiseSessionRequest({ ...elevationAsk, ask: { ...elevationAsk.ask, invocation: "2" } }, context),
			);
			assert.ok(
				joinElevation.some(
					(steps) =>
						steps.some((step) => step.includes(`${T}.requests:by_open_key`)) &&
						!steps.some((step) => step.includes("TEMP B-TREE")),
				),
				joinElevation.flat().join(" | "),
			);
			// The activation pass's page of a kind's rows not settled (`runs-pass.ts`), read as the store went live:
			// index `pending_runs` (the state and the kind equalities, then the id in its order), never a sort.
			const passRead = await eventually(
				() => [...ever].find((sql) => sql.includes('"runsState" = ')),
				(sql) => sql !== undefined,
			);
			const passPlan = plan(passRead!);
			assert.ok(
				passPlan.some((step) => /^SEARCH t USING (COVERING )?INDEX \S+:pending_runs /.test(step)) &&
					!passPlan.some((step) => step.includes("TEMP B-TREE")),
				passPlan.join(" | "),
			);
			// A move's report and the move (ERNDL-1343): the report's archived-below read seeks index `archived_paths`
			// (`archived` an equality, the subtree's path range in its order: Astra, round 1), and no read sorts.
			const moving = await area("moving", team);
			await area("below", moving);
			const movePlans = await plansOf(async () => {
				await things.moveReport({ parent: team, workspace: moving, to: other }, context);
				await things.moveWorkspace({ parent: team, workspace: moving, to: other }, context);
			});
			assert.ok(
				movePlans.some((plan) => plan.some((step) => step.includes(`${T}.workspaces:archived_paths`))),
				"the report's archived-below read uses index archived_paths",
			);
			for (const plan of movePlans) {
				for (const step of plan.filter(
					(each) => !/^(LIST SUBQUERY|SCAN json_each|SCAN j VIRTUAL TABLE|CREATE BLOOM FILTER)/.test(each),
				)) {
					assert.ok(/^SEARCH \S+ USING /.test(step) && !step.includes("TEMP B-TREE"), plan.join(" | "));
				}
			}
			// The request is in team, not in this subtree. A request-free subtree should still cost one probe for its
			// places and one for its asking sessions, however many lines it contains.
			for (const action of ["archive", "cut"] as const) {
				const workspace = await area(action, other);
				const child = await area("child", workspace);
				await area("grandchild", child);
				const target = { parent: other, workspace };
				const before = runs.length;
				if (action === "archive") await things.setArchived({ ...target, archived: true }, context);
				else await things.removeWorkspace(target, context);
				const requests = `${T}.requests`;
				// The deadline loop can wake after the commit; its two heads are not departure probes.
				const probes = runs
					.slice(before)
					.filter((sql) => sql.includes(`"${requests}"`) && !/ORDER BY t\."(?:expiresAt|closedAt)" ASC/.test(sql));
				assert.equal(probes.length, 2, `${action}: two Requests departure probes for the whole subtree`);
				for (const [i, [column, index]] of [
					["workspace", "by_place"],
					["session", "by_session"],
				].entries()) {
					const steps = plan(probes[i]!);
					const shown = `${action}: ${steps.join(" | ")}`;
					assert.ok(
						steps.some(
							(step) =>
								step.startsWith("SEARCH t USING ") &&
								step.includes(`INDEX ${requests}:${index} (${column}=? AND closedAt=?)`),
						),
						shown,
					);
					assert.ok(!steps.some((step) => step.includes("TEMP B-TREE")), shown);
				}
			}
			// The writes that look rows up.
			const sub = await area("sub", team);
			await things.make({ kind: Board.name, name: "b", workspace: sub, input: {}, by }, context);
			for (const write of [
				() => things.remove({ workspace: pi, thing: idList[2]! }, context),
				() => things.deleteEverythingFrom({ source: by }, context),
				() =>
					things.setRole(
						{ workspace: team, party: { kind: "person", person: ben }, role: "viewer", source: by, by },
						context,
					),
				// An invite made (its sweep: the expired links, oldest first) and a redemption (a row by the link).
				() => things.createInvite({ workspace: team, note: "x", role: "viewer", by }, context),
				async () => {
					const { link } = await things.createInvite({ workspace: team, role: "viewer", by }, context);
					await things.redeemInvite({ link, name: "y" }, context);
				},
				async () => {
					await things.removeWorkspace({ workspace: team }, context);
					await eventually(
						() =>
							unrecorded(
								`SELECT count(*) AS n FROM chord_documents WHERE namespace = 'chord.jobs' AND kind = 'pi.things.remove' AND retired_at IS NULL`,
							).get()!.n,
						(n) => n === 0,
					);
				},
			]) {
				for (const plan of await plansOf(write)) {
					// A cache's read-back binds its keys as one JSON array (`json_each`, aliased `j`): a scan of that array
					// only; a bloom filter over it is a filter, not a scan.
					for (const step of plan.filter(
						(each) => !/^(LIST SUBQUERY|SCAN json_each|SCAN j VIRTUAL TABLE|CREATE BLOOM FILTER)/.test(each),
					)) {
						assert.ok(/^SEARCH \S+ USING /.test(step) && !step.includes("TEMP B-TREE"), plan.join(" | "));
					}
				}
			}
			// An archive and its restore (a session with its agent put in elsewhere, a board, a mark): every read searches
			// by the subtree's path, a key or an index of the written column, never index `live` by `archivedAt` alone
			// (that walks every live row).
			const kids = await area("kids", other);
			const session = await things.makeWorkspace(
				{
					kind: TestArea.name,
					workspace: kids,
					name: "s",
					input: {},
					by: { kind: "person", person: ann },
				},
				context,
			);
			const agent = { kind: "agent", session: sessionOf(session) } as const;
			await things.setRole({ workspace: other, party: agent, role: "editor", source: by, by: by }, context);
			await things.setRole({ workspace: pi, party: agent, role: "none", source: by, by }, context);
			await things.make({ kind: Board.name, name: "b", workspace: session, input: {}, by }, context);
			const archivePlans = await plansOf(async () => {
				await things.setArchived({ parent: other, workspace: kids, archived: true }, context);
				await things.setArchived({ parent: other, workspace: kids, archived: false }, context);
				await things.setArchived({ parent: other, workspace: kids, archived: true }, context);
				await things.setArchived({ parent: kids, workspace: session, archived: false }, context).catch(() => null);
				await things.setArchived({ parent: other, workspace: session, archived: false }, context);
			});
			for (const plan of archivePlans) {
				// A list filtering a searched read (the archives a restore involves) may get a Bloom filter: no scan.
				for (const step of plan.filter(
					(each) => !/^(LIST SUBQUERY|SCAN json_each|SCAN j VIRTUAL TABLE|CREATE BLOOM FILTER)/.test(each),
				)) {
					assert.ok(/^SEARCH \S+ USING /.test(step) && !step.includes("TEMP B-TREE"), plan.join(" | "));
					assert.ok(!/:live \(archivedAt=\?\)$/.test(step), plan.join(" | "));
				}
			}
			// A guest's redemption reads no group by its manager (`by_manager`, `outside_of`): the cache answers.
			const guestPlans = await plansOf(async () => {
				const { link } = await things.createInvite({ workspace: other, role: "viewer", by }, context);
				await things.redeemInvite({ link, name: "z" }, context);
			});
			assert.ok(
				!guestPlans.some((plan) => plan.some((step) => /by_manager|outside_of/.test(step))),
				guestPlans.map((plan) => plan.join(" | ")).join("\n"),
			);
			// The store's timer: its read of the nearest end seeks index `by_until`, in its order.
			const nearest = await eventually(
				() => [...ever].filter((sql) => sql.includes(`"${T}.elevations"`) && sql.includes(`ORDER BY t."until"`)),
				(found) => found.length > 0,
			);
			for (const sql of nearest)
				assert.ok(
					plan(sql).every((step) => step.includes("elevations:by_until") && !step.includes("TEMP B-TREE")),
					`the nearest end's read: ${plan(sql).join(" | ")}`,
				);
			// A link's revoke with its people (index `by_source_party`, in its order): 101 redeemers' rows, two pages, each
			// a seek, none sorted.
			const crowd = await things.createInvite({ workspace: other, role: "viewer", uses: "unlimited", by }, context);
			for (let i = 0; i < 101; i++) await things.redeemInvite({ link: crowd.link, name: `r${i}` }, context);
			const revokePlans = await plansOf(() =>
				things.revokeInvite({ workspace: other, invite: crowd.invite, removePeople: true }, context),
			);
			const revokeReads = revokePlans.filter((plan) =>
				plan.some((step) => step.includes(`${T}.roles:by_source_party`)),
			);
			assert.ok(
				revokeReads.length >= 2,
				`the rows read in two pages: ${revokePlans.map((plan) => plan.join(" | ")).join("\n")}`,
			);
			for (const plan of revokeReads)
				assert.ok(!plan.some((step) => step.includes("TEMP B-TREE")), `a revoke's page sorts: ${plan.join(" | ")}`);
			// Of everything read since the start, no table of the store is read whole, but version 1's pending secrets,
			// which the store moves into `secrets` as it goes live (`movePendingSecrets`): empty after the first start;
			// and the values pushed from the config files, read whole as the store opens (a row per field a file sets);
			// and the elevations' ends still to tell, read whole as the store goes live (a row per end not yet placed).
			const scans = [...ever].filter(
				(sql) =>
					sql.includes(`"${T}.`) &&
					!sql.includes(`"${T}.pending-secrets"`) &&
					!sql.includes(`"${T}.policy-pushed"`) &&
					!sql.includes(`"${T}.elevation-ends"`) &&
					plan(sql).some((step) => /^SCAN t( |$)/.test(step)),
			);
			assert.deepEqual(scans, []);
			people.release();
		} finally {
			await host.close(context);
			await store.close(context);
		}
	});
});
