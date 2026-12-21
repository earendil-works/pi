// A session's folders source (`place-folders.ts`, `SessionFolders`): the folders on one machine where its main
// conversation and each subagent not archived work, live, a sorted set: the main conversation's location on that
// machine and on no other; a subagent with a location of its own adds it, one following the session adds none,
// archiving it drops it; a move of the main conversation moves them; every choice read, however many (a subagent's
// own folder found among 600); a change of no folder keeps the same array; a workspace that is no session has none.
// One sessions server per case.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { SessionFolders } from "../place-folders.ts";
import { type SessionsServer, sessionsServer, withMachines } from "./sessions.ts";

let s: SessionsServer;
/** This device's thing. */
let device: MachineId;

beforeEach(async () => {
	s = await sessionsServer(context, await withMachines(context));
	const one = await s.n.host.get(OneThing, { kind: ThisDevice.name }, context);
	device = ids.thing(await until(one.thing, (id) => id !== "", within("This device", context)), MachineV1);
	one.release();
});

afterEach(() => s.close());

/** `workspace`'s folders on `machine` as the server holds them, released after the case. */
async function foldersOf(
	workspace: WorkspaceId,
	machine: MachineId,
	held: Reference<typeof SessionFolders>[],
): Promise<Reference<typeof SessionFolders>> {
	const source = await s.n.host.get(SessionFolders, { workspace, machine }, context);
	held.push(source);
	return source;
}

/** Waits until `source`'s folders are `folders`, in that order. */
async function folders(source: Reference<typeof SessionFolders>, expected: readonly FolderPath[], what: string) {
	const now = await until(
		source.folders,
		(value) => value.length === expected.length && value.every((folder, at) => folder === expected[at]),
		within(what, context),
	);
	assert.deepEqual(now, expected);
}

describe("a session's folders", () => {
	let held: Reference<typeof SessionFolders>[];

	beforeEach(() => {
		held = [];
	});

	afterEach(() => {
		for (const source of held) source.release();
	});

	it("are where its main conversation works, on that machine alone", async () => {
		const work = await s.folder("/work");
		const session = await s.session("Robot", {
			location: { kind: "folder", location: { machine: device, folder: work } },
		});
		await folders(await foldersOf(session, device, held), [work], "the main conversation's folder");
		await folders(await foldersOf(session, ids.thing("box", MachineV1), held), [], "none on another machine");
	});

	it("add each subagent's own folder, none for one following the session, and drop an archived one's", async () => {
		const work = await s.folder("/work");
		const tree = await s.folder("/tree");
		const session = await s.session("Robot", {
			location: { kind: "folder", location: { machine: device, folder: work } },
		});
		const agentThing = await s.agentOf(session);
		const source = await foldersOf(session, device, held);
		await folders(source, [work], "the main conversation's folder");
		const reviewer = ids.conversation("7");
		await s.store.addAgent(
			{
				agentThing,
				agent: { conversation: reviewer, name: "reviewer", location: { machine: device, folder: tree } },
			},
			context,
		);
		await s.store.addAgent({ agentThing, agent: { conversation: ids.conversation("8"), name: "helper" } }, context);
		await folders(source, [tree, work].sort(), "the reviewer's worktree");
		await s.store.archive({ agentThing, conversation: reviewer, archived: true }, context);
		await folders(source, [work], "the archived reviewer's folder dropped");
	});

	it("move with the main conversation", async () => {
		const work = await s.folder("/work");
		const next = await s.folder("/next");
		const session = await s.session("Robot", {
			location: { kind: "folder", location: { machine: device, folder: work } },
		});
		const agentThing = await s.agentOf(session);
		const source = await foldersOf(session, device, held);
		await folders(source, [work], "the first folder");
		await s.store.moveLocation({ agentThing, location: { machine: device, folder: next } }, context);
		await folders(source, [next], "the folder moved to");
	});

	it("read every choice: a subagent's own folder is found among 600", async () => {
		const work = await s.folder("/work");
		const tree = await s.folder("/tree");
		const session = await s.session("Robot", {
			location: { kind: "folder", location: { machine: device, folder: work } },
		});
		const agentThing = await s.agentOf(session);
		for (let n = 1; n <= 600; n++) {
			// The last one's key sorts last among the choices: past any capped read of them.
			const conversation = ids.conversation(String(1000 + n));
			const location = n === 600 ? { location: { machine: device, folder: tree } } : {};
			await s.store.addAgent({ agentThing, agent: { conversation, name: `helper ${n}`, ...location } }, context);
		}
		await folders(await foldersOf(session, device, held), [tree, work].sort(), "the last subagent's own folder");
	});

	it("keep the same array while no folder changes", async () => {
		const work = await s.folder("/work");
		const session = await s.session("Robot", {
			location: { kind: "folder", location: { machine: device, folder: work } },
		});
		const agentThing = await s.agentOf(session);
		const source = await foldersOf(session, device, held);
		const watch = await source.folders.watch(context);
		try {
			await folders(source, [work], "the folder");
			const before = source.folders.value;
			const reviewer = ids.conversation("7");
			await s.store.addAgent({ agentThing, agent: { conversation: reviewer, name: "reviewer" } }, context);
			await s.store.setModel({ agentThing, conversation: reviewer, model: null }, context);
			await s.store.archive({ agentThing, conversation: reviewer, archived: true }, context);
			// A change that is no folder's (the choices and the archive read again): the same array.
			await folders(source, [work], "the folder still");
			assert.ok(source.folders.value === before, "the same array");
		} finally {
			await watch.stop();
		}
	});

	it("are none for a workspace that is no session", async () => {
		await folders(await foldersOf(s.n.pi, device, held), [], "none at Pi");
	});
});
