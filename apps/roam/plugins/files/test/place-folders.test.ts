// `PlaceFoldersOf` (`place-folders.ts`): every place kind's folders source followed for a place, on Pi Roam's real
// server with a test plugin of two sources a case drives (`test/plugins/place-source`). Pins: a source contributed
// after a person with Read was refused reaches them at once; a source that fails counts as none and its recovery with
// the same folders is told; one source failing leaves another's changes told; a source whose watch ends counts as none;
// a registry change while a source changes loses no change; the sources are let go of once the object lingered out.
//
// One server for the file's cases: each case follows a place of its own (a source object per place), and puts the
// control back to none at its start (the control is the server's, shared).

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Reference, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { PlaceFoldersOf } from "@earendil-works/pi-roam/v1/server/files";
import { ids, person, type TestServer, testServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { Control, type Mode } from "../../../test/plugins/place-source/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { Files } from "../contract.ts";

/** The place source test plugin. */
const PLACE_SOURCE = fileURLToPath(new URL("../../../test/plugins/place-source/", import.meta.url));

let server: TestServer;
let device: MachineId;
let control: Reference<typeof Control>;
/** A place of the case's own. */
let place: WorkspaceId;
let places = 0;

before(async () => {
	server = await testServer({ plugins: [PLACE_SOURCE] }, context);
	const one = await server.host.get(OneThing, { kind: ThisDevice.name }, context);
	// This device's one thing implements the machine interface.
	device = (await until(one.thing, (thing) => thing !== "", within("This device", context))) as MachineId;
	one.release();
	control = await server.host.get(Control, {}, context);
});

after(async () => {
	control?.release();
	await server?.close(context);
});

beforeEach(async () => {
	place = ids.workspace(`place-${++places}`);
	await control.contribute({ on: false }, context);
	await control.set({ source: "a", mode: NONE }, context);
	await control.set({ source: "b", mode: NONE }, context);
});

/** No folders. */
const NONE: Mode = { kind: "folders", folders: [] };

/** These folders. */
const folders = (...paths: string[]): Mode => ({ kind: "folders", folders: paths });

/** The place's folders, followed for the case (released at its end through `t`). */
async function followed(t: { after(fn: () => unknown): void }): Promise<Reference<typeof PlaceFoldersOf>> {
	const ref = await server.host.get(PlaceFoldersOf, { workspace: place, machine: device }, context);
	const watch = await ref.folders.watch(context);
	t.after(async () => {
		await watch.stop();
		ref.release();
	});
	return ref;
}

/** Waits until `ref`'s folders are `expected`, in that order. */
async function folderIs(ref: Reference<typeof PlaceFoldersOf>, expected: readonly string[], what: string) {
	await until(
		ref.folders,
		(value) => value.length === expected.length && value.every((folder, at) => folder === expected[at]),
		within(what, context),
	);
}

describe("a place's folders", () => {
	it("reach a person with Read at once from a source contributed after they were refused", async (t) => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-place-")));
		t.after(() => rm(dir, { recursive: true, force: true }));
		await writeFile(join(dir, "a.txt"), "hello");
		const pi = await server.host.root(async (ctx) => (await thingsStore(server.host, ctx)).pi, context);
		const ben = await person(server, { name: "Ben", in: [pi] }, context);
		// Read alone on This device: a row on the machine.
		await server.host.root(async (ctx) => {
			const things = await thingsStore(server.host, ctx);
			const party = { kind: "person", person: ben.person } as const;
			await things.setRole({ workspace: pi, thing: device, party, role: "viewer", source: BY, by: BY }, ctx);
		}, context);
		const client = await server.client(ben, context);
		t.after(() => client.close(context));
		const files = await client.get(Files, { workspace: pi, machine: device }, context);
		await assert.rejects(files.read({ path: join(dir, "a.txt") }, context), "refused before the source");
		await control.set({ source: "a", mode: folders(dir) }, context);
		await control.contribute({ on: true }, context);
		const read = await eventually(
			() => files.read({ path: join(dir, "a.txt") }, context).catch(() => undefined),
			(content) => content !== undefined,
		);
		assert.equal(read?.kind, "text");
	});

	it("count a source that fails as none, and tell its recovery with the same folders", async (t) => {
		const ref = await followed(t);
		await control.set({ source: "b", mode: folders("/work") }, context);
		await folderIs(ref, ["/work"], "the folder");
		await control.set({ source: "b", mode: { kind: "failed" } }, context);
		await folderIs(ref, [], "none while it failed");
		assert.equal(ref.state.value.kind, "live", "the member never fails");
		await control.set({ source: "b", mode: folders("/work") }, context);
		await folderIs(ref, ["/work"], "the folder again");
	});

	it("tell another source's changes while one has failed", async (t) => {
		await control.contribute({ on: true }, context);
		const ref = await followed(t);
		await control.set({ source: "a", mode: folders("/a") }, context);
		await control.set({ source: "b", mode: folders("/b") }, context);
		await folderIs(ref, ["/a", "/b"], "both");
		await control.set({ source: "a", mode: { kind: "failed" } }, context);
		await folderIs(ref, ["/b"], "a's none");
		await control.set({ source: "b", mode: folders("/c") }, context);
		await folderIs(ref, ["/c"], "b's change told");
	});

	it("count a source whose watch ended as none", async (t) => {
		const ref = await followed(t);
		await control.set({ source: "b", mode: folders("/work") }, context);
		await folderIs(ref, ["/work"], "the folder");
		await control.set({ source: "b", mode: { kind: "ended" } }, context);
		await folderIs(ref, [], "none once ended");
	});

	it("lose no change of a source while the registry changes", async (t) => {
		const ref = await followed(t);
		await control.set({ source: "b", mode: folders("/b1") }, context);
		await folderIs(ref, ["/b1"], "the first folder");
		await control.set({ source: "a", mode: folders("/a") }, context);
		await Promise.all([
			control.contribute({ on: true }, context),
			control.set({ source: "b", mode: folders("/b2") }, context),
		]);
		await folderIs(ref, ["/a", "/b2"], "a's folder and b's change");
	});

	// `PlaceFoldersOf` lingers a minute after its last holder (`LINGER_MS`): its sources are let go of after that.
	it("let go of the sources once the object lingered out (slow)", async () => {
		const live = await until(control.live, () => true, within("the count", context));
		const ref = await server.host.get(PlaceFoldersOf, { workspace: place, machine: device }, context);
		const watch = await ref.folders.watch(context);
		await until(control.live, (count) => count > live, within("b's source live", context));
		await watch.stop();
		ref.release();
		await until(control.live, (count) => count === live, within("b's source let go of", context));
	});
});
