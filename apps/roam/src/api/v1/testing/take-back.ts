// Taking back what a case left on a test server (`kept-servers.ts`), as the server: each row the case made is removed
// and each it changed set back by the writes production uses, so what follows a removal follows here too (the kinds'
// hooks, the sessions' workers, the caches). It tries what it knows; `ServerRows` proves the outcome.

import type { Context } from "@earendil-works/chord/context";
import type {
	GroupId,
	Host,
	PersonId,
	PiRoamPrincipal,
	Reference,
	SignInId,
	ThingId,
	ThingOrWorkspaceId,
	ViewId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { ThingMarks, ThingsStore } from "../../../things/contract.server.ts";
import type { Item, Party, Source } from "../../../things/contract.ts";
import type { Role } from "../../../things/rungs.ts";
import { opensWithOf } from "../../../things/tables.ts";
import type { Row, ServerRows } from "./server-rows.ts";

type Store = Reference<typeof ThingsStore>;

/** Removes what `rows` has beyond the baseline on `host`'s server and sets back what differs, as far as it knows how. */
export function takeBack(host: Host<PiRoamPrincipal>, rows: ServerRows, context: Context): Promise<void> {
	const signIns = rows.has("pi.sign-in.sign-ins");
	return host.root(async (ctx) => {
		const store = await ctx.get(ThingsStore, {});
		const pi = await store.pi({}, ctx);
		if (signIns) await endSignIns(await ctx.get(SignIns, {}), rows, ctx);
		// What is of something the case made goes with it, in commits of its own after the removal's.
		const gone = new Set(
			[made(rows, "pi.things.workspaces", "workspace"), made(rows, "pi.things.things", "thing")].flatMap((found) =>
				found.map((row) => row.workspace ?? row.thing),
			),
		);
		await removeMade(store, pi, rows, ctx);
		await setBackPi(store, pi, rows, ctx);
		await setBackAccess(store, pi, rows, gone, ctx);
		const { value: marks } = await host.registry(ThingMarks, ctx);
		for (const row of rows.added("pi.things.marks")) {
			if (gone.has(row.row)) continue;
			const mark = text(row, "mark");
			const declared = marks.get(mark)?.value;
			if (declared === undefined) continue;
			const [person, of] = [text<PersonId>(row, "person"), text<ThingOrWorkspaceId>(row, "row")];
			await store.setMark({ person, workspace: pi, row: of, mark, value: declared.fallback }, ctx);
		}
	}, context);
}

/** Ends the sign-ins the case made: its page's, a client's of the sign-in plugin. */
async function endSignIns(signIns: Reference<typeof SignIns>, rows: ServerRows, ctx: Context): Promise<void> {
	for (const row of rows.added("pi.sign-in.sign-ins"))
		await signIns.revoke({ person: text<PersonId>(row, "person"), signIn: text<SignInId>(row, "signIn") }, ctx);
}

/** Removes the workspaces, things, groups and persons the case made. */
async function removeMade(store: Store, pi: WorkspaceId, rows: ServerRows, ctx: Context): Promise<void> {
	const workspaces = made(rows, "pi.things.workspaces", "workspace");
	const below = new Set(workspaces.map((row) => text(row, "workspace")));
	// A workspace's removal takes everything below it.
	for (const row of workspaces)
		if (!below.has(text(row, "parent")))
			await store.removeWorkspace({ workspace: text<WorkspaceId>(row, "workspace") }, ctx);
	for (const row of made(rows, "pi.things.places", "thing")) {
		const workspace = text<WorkspaceId>(row, "workspace");
		if (!below.has(workspace)) await store.remove({ workspace, thing: text<ThingId>(row, "thing") }, ctx);
	}
	for (const row of made(rows, "pi.things.groups", "group"))
		await store.removeGroup({ workspace: pi, group: text<GroupId>(row, "group") }, ctx);
	for (const row of made(rows, "pi.things.persons", "person"))
		await store.removePerson({ person: text<PersonId>(row, "person") }, ctx);
}

/** Sets back Pi's own line and the install's default app, and the names of the things and persons that stay. */
async function setBackPi(store: Store, pi: WorkspaceId, rows: ServerRows, ctx: Context): Promise<void> {
	for (const row of rows.lost("pi.things.workspaces")) {
		const workspace = text<WorkspaceId>(row, "workspace");
		await store.renameWorkspace({ workspace, name: text(row, "name") }, ctx);
		const opensWith = opensWithOf({ view: text<ViewId>(row, "view"), opensApp: flag(row, "opensApp") });
		await store.setOpensWith({ workspace, opensWith }, ctx);
		await store.setDefaults({ workspace, showsThings: flag(row, "showsThings") }, ctx);
		await store.setPrivate({ workspace, private: flag(row, "private") }, ctx);
	}
	for (const row of rows.lost("pi.things.things"))
		await store.rename({ thing: text<ThingId>(row, "thing"), name: text(row, "name") }, ctx);
	for (const row of rows.lost("pi.things.persons"))
		await store.renamePerson({ person: text<PersonId>(row, "person"), name: text(row, "name") }, ctx);
	for (const row of rows.lost("pi.things.home")) await store.setDefaultApp({ app: text<ViewId>(row, "app") }, ctx);
	for (const row of rows.added("pi.things.switches"))
		if (row.workspace === pi) await store.setSwitch({ workspace: pi, item: json<Item>(row, "item") }, ctx);
}

/** Removes the roles, elevations and invite links the case gave at what stays, and gives back the roles it took. */
async function setBackAccess(
	store: Store,
	pi: WorkspaceId,
	rows: ServerRows,
	gone: ReadonlySet<unknown>,
	ctx: Context,
): Promise<void> {
	const staying = (table: string, at: string) => rows.added(table).filter((row) => !gone.has(row[at]));
	for (const row of staying("pi.things.invites", "workspace"))
		await store.revokeInvite({ workspace: pi, invite: text(row, "invite"), removePeople: false }, ctx);
	for (const row of staying("pi.things.elevations", "at"))
		await store.takeBack({ workspace: text<WorkspaceId>(row, "at"), party: json<Party>(row, "party") }, ctx);
	const at = (row: Row) => {
		const id = text<ThingOrWorkspaceId>(row, "at");
		return { workspace: pi, ...(id === pi ? {} : { thing: id as ThingId }), party: json<Party>(row, "party") };
	};
	for (const row of staying("pi.things.roles", "at")) await store.unsetRole(at(row), ctx);
	for (const row of rows.lost("pi.things.roles"))
		await store.setRole(
			{
				...at(row),
				role: text<Role>(row, "role"),
				extras: json<string[]>(row, "extras"),
				source: json<Source>(row, "source"),
				by: json<Source>(row, "by"),
			},
			ctx,
		);
}

/** The rows of `table` whose `key` the baseline has none of: made, not changed. */
function made(rows: ServerRows, table: string, key: string): readonly Row[] {
	const changed = new Set(rows.lost(table).map((row) => row[key]));
	return rows.added(table).filter((row) => !changed.has(row[key]));
}

// The store's own columns as SQLite keeps them: a text (an id its column typed), a flag as a number, JSON as text.

function text<T extends string = string>(row: Row, column: string): T {
	return row[column] as T;
}

function flag(row: Row, column: string): boolean {
	return row[column] === 1;
}

function json<T>(row: Row, column: string): T {
	return JSON.parse(text(row, column)) as T;
}
