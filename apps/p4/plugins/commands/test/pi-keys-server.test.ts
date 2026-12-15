// The Pi's `keybindings.json` on a test server (`pi-keys-server.ts`): read at the server's start from the Pi's config
// folder (the test server's data directory), its changes served to every person signed in (`PiKeys`), how it stands to
// owners only (`PiKeysFile`); a skipped entry left out and named; a broken file keeping the last good file's changes
// in effect across a restart, its error to owners only; no file, no changes and nothing kept.

import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { BACKGROUND_CONTEXT as context, isChordError, type P4Principal, until } from "@earendil-works/p4/v1";
import { owner, person, type TestServer, testServer, within } from "@earendil-works/p4/v1/testing";
import { type FileStatus, KEYBINDINGS_FILE, PiKeys, PiKeysFile, type StoredChanges } from "../own.ts";

let t: TestServer;

beforeEach(async () => {
	t = await testServer({}, context);
});

afterEach(() => t.close(context));

/** Writes the Pi's file, then restarts the server: the file is read at a start. */
async function withFile(text: string | undefined): Promise<void> {
	const path = join(t.dataDir, KEYBINDINGS_FILE);
	if (text === undefined) await rm(path, { force: true });
	else await writeFile(path, text);
	t = await t.restart(context);
}

/** The Pi's changes as `principal` reads them, once they are `expected`. */
async function keysAre(principal: P4Principal, expected: StoredChanges): Promise<void> {
	const ref = await (await t.client(principal, context)).get(PiKeys, {}, context);
	const keys = await until(ref.keys, (keys) => isDeepStrictEqual(keys, expected), within("the Pi's keys", context));
	assert.deepEqual(keys, expected);
}

/** How the file stands to an owner, once it is of `kind`. */
async function statusOf(kind: FileStatus["kind"]): Promise<FileStatus> {
	const ref = await (await t.client(await owner(t, context), context)).get(PiKeysFile, {}, context);
	assert.equal(ref.path.value, join(t.dataDir, KEYBINDINGS_FILE));
	return until(ref.status, (status) => status.kind === kind, within(`the file ${kind}`, context));
}

const ANNAS: StoredChanges = {
	"pi.terminals.new-terminal": { add: ["mod+t"], remove: ["mod+shift+t"] },
	"pi.sessions.open": { add: [{ key: "mod+1", args: { session: "s1" } }] },
};

describe("the Pi's keybindings.json", () => {
	it("is read at the start and served to every person signed in", async () => {
		await withFile(JSON.stringify({ $schema: "https://pi.dev/schemas/p4-keys.json", ...ANNAS }));
		const leo = await person(t, { name: "Leo" }, context);
		await keysAre(leo, ANNAS);
		await keysAre(await owner(t, context), ANNAS);
		assert.deepEqual(await statusOf("read"), { kind: "read", skipped: {} });
		assert.deepEqual(t.errors, []);
	});

	it("skips an entry holding a key that doesn't parse, and names it to owners", async () => {
		await withFile(JSON.stringify({ ...ANNAS, "acme.tools.run": { add: ["mod+nope"] } }));
		await keysAre(await owner(t, context), ANNAS);
		const status = await statusOf("read");
		assert.deepEqual(status.kind === "read" ? Object.keys(status.skipped) : [], ["acme.tools.run"]);
		assert.deepEqual(t.errors, []);
	});

	it("keeps the last good file's changes while it is broken, its error to owners only", async () => {
		await withFile(JSON.stringify(ANNAS));
		await keysAre(await owner(t, context), ANNAS);
		await withFile("{ not json");
		const leo = await person(t, { name: "Leo" }, context);
		await keysAre(leo, ANNAS);
		const status = await statusOf("broken");
		assert.equal(status.kind === "broken" && status.lastGood, true);
		await assert.rejects(
			(await t.client(leo, context)).get(PiKeysFile, {}, context),
			(error) => isChordError(error) && error.code === "forbidden",
			"the path and the error are the owners' only",
		);
		assert.deepEqual(t.errors, []);
	});

	it("has no changes without a file, and keeps none from one removed", async () => {
		await withFile(JSON.stringify(ANNAS));
		await keysAre(await owner(t, context), ANNAS);
		await withFile(undefined);
		await keysAre(await owner(t, context), {});
		await statusOf("missing");
		await withFile("[]");
		const status = await statusOf("broken");
		assert.equal(status.kind === "broken" && status.lastGood, false, "the removed file's changes are gone");
		assert.deepEqual(t.errors, []);
	});
});
