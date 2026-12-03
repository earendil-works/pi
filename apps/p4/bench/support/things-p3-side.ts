// The p3 side of the things bench (`bench/things.ts`, `--app p3`): p3's things plugin (main's, frozen) with its test
// kind, its store's writes as the bench names them, in one file that goes when p3 does. p3 is driven, never edited.

import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	openStore,
	type P3Principal,
	Server,
	sqliteBackend,
} from "@earendil-works/p3/v1";
import type { TelemetryContext } from "@earendil-works/pi-telemetry";
import { Gives, ThingsStore } from "../../../p3/plugins/things/contract.server.ts";
import { Group } from "../../../p3/plugins/things/contract.ts";
import { BOARD, Board } from "../../../p3/plugins/things/test/kinds.ts";
import { RUNTIME, signInsStub, THINGS } from "../../../p3/plugins/things/test/world.ts";
import type { BenchSide } from "../things.ts";

/** p3's things plugin with its test board on a host of its own, recording into `telemetry`. */
export async function p3Side(telemetry: TelemetryContext): Promise<BenchSide> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
	const host = createHost<P3Principal>({
		address: Server(),
		principal: { kind: "server" },
		store,
		telemetry,
		readyTimeout: 60_000,
		onError: (error) => console.error(error),
	});
	const plugins = [THINGS, RUNTIME, BOARD, signInsStub().plugin];
	await host.load(plugins, context);
	let things = await host.get(ThingsStore, {}, context);
	const pi = (await things.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	return {
		name: "p3",
		// The two sides' hosts and contracts are Chord's alike; the driver reads them as plain Chord.
		host: host as never,
		contract: Board.contract as never,
		boardPlugin: "p3-test-board",
		pi,
		space: (name, parent, by) =>
			things.createWorkspace({ kind: "things.workspace", name, parent, by: p3(by) }, context),
		board: (workspace, by) => things.create({ kind: Board.name, name: "t", workspace, by: p3(by) }, context),
		person: (name, madeBy) => things.createPerson({ name, madeBy: p3(madeBy) }, context),
		group: (name, managedBy, outside) => things.makeGroup({ name, managedBy: p3(managedBy), outside }, context),
		addToGroup: (group, person, source) => things.addToGroup({ group, person, source: p3(source) }, context),
		putParty: (workspace, party, source) => things.putParty({ workspace, party, source: p3(source) }, context),
		setTicks: (source, grants) => things.setGrants({ source: p3(source), grants }, context),
		removeWorkspace: (workspace) => things.removeWorkspace({ workspace }, context),
		deleteEverythingFrom: (source) => things.deleteEverythingFrom({ source: p3(source) }, context),
		parentOf: async (workspace) => (await things.workspaces.one.page({ workspace }, 1, context)).items[0]!.parent,
		boards: async (workspace, caller) => {
			const gives = await host.get(Gives, { workspace, caller }, context);
			const boards = Object.entries(gives.answers.value)
				.filter(([, answer]) => answer.kind === Board.name)
				.map(([thing]) => thing);
			gives.release();
			return boards;
		},
		owner: async () => (await things.machineOwner({}, context)).person,
		picker: async (workspace, person) =>
			(await things.picker({ workspace, caller: { kind: "person", person }, query: "" }, context)).length,
		groupContract: Group as never,
		reloadThings: async () => {
			const report = await host.reload(
				plugins.map((plugin) => (plugin === THINGS ? { ...plugin, facet: { ...plugin.facet } } : plugin)),
				context,
			);
			if (report.failed.length > 0) throw new Error("the reload failed", { cause: report.failed[0]!.error });
			things = await host.get(ThingsStore, {}, context);
		},
		rename: undefined,
		link: undefined,
		devices: undefined,
		area: undefined,
		close: async () => {
			await host.close(context);
			await store.close(context);
		},
	};
}

/**
 * A source or a manager as p3 types it: the bench names only persons, plugins, things and `people`, which p3's unions
 * have alike (p4 renamed only p3's `identity`).
 */
function p3(value: unknown): never {
	return value as never;
}
