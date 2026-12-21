// The Pi's and the device policy's `keybindings.json` on a test server (`pi-keys-server.ts`), read through the config
// reader: an edit reaches a held `PiKeys` as it is saved; comments and trailing commas read; the device policy's file
// applies apart from the Pi's (`admin`, `keys`); an entry that doesn't check is skipped and reported, and `check` waits
// for that report; an unknown command id is kept; a file that isn't an object is a problem: no changes at a start, the
// last good ones while running; a layer that can't be read applies its last good changes, reported held; a removed
// file's changes never come back; `pi-roam config` shows a key by its text, never its args; how each layer stands is
// the owners' only (`PiKeysFile`). Each case has its own server with only the commands and preferences plugins: each
// writes the files every object of the server reads.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
	type ConfigFileReport,
	configReportLines,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PiRoamPrincipal,
	until,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { owner, person, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { onlyBuiltIns } from "../../../test/support.ts";
import { KEYS_REPORTER } from "../own.server.ts";
import { type KeysLayerStatus, PiKeys, PiKeysFile, type StoredChanges } from "../own.ts";

const FILE = "keybindings.json";

const MARKER = "SECRET-MARKER-5e1c";

let t: TestServer;
let admin: string;

beforeEach(async () => {
	admin = await mkdtemp(join(tmpdir(), "pi-roam-keys-admin-"));
});

afterEach(async () => {
	await t?.close(context);
	await rm(admin, { recursive: true, force: true });
});

/** Starts the case's server, with only the commands plugin and the device policy folder `admin`. */
async function started(): Promise<void> {
	t = await testServer(
		{ admin: { folder: admin }, leaveOut: onlyBuiltIns("commands", "preferences"), bases: "installed" },
		context,
	);
}

/** The changes `principal` reads, held, once both layers are `expected`. */
async function keysAre(
	principal: PiRoamPrincipal,
	expected: { readonly keys: StoredChanges; readonly admin: StoredChanges },
): Promise<void> {
	const ref = await (await t.client(principal, context)).get(PiKeys, {}, context);
	await until(ref.keys, (keys) => isDeepStrictEqual(keys, expected.keys), within("the Pi's keys", context));
	await until(
		ref.admin,
		(keys) => isDeepStrictEqual(keys, expected.admin),
		within("the device policy's keys apart", context),
	);
}

/** How `layer` stands to an owner, once `ready` holds for it. */
async function layerIs(
	layer: "admin" | "pi",
	ready: (status: KeysLayerStatus) => boolean,
	what: string,
): Promise<KeysLayerStatus> {
	const ref = await (await t.client(await owner(t, context), context)).get(PiKeysFile, {}, context);
	const layers = await until(ref.layers, (now) => ready(now[layer]), within(what, context));
	return layers[layer];
}

/** The file as `pi-roam config check` reports it, the check settled. */
async function checked(): Promise<{ readonly checked: boolean; readonly file: ConfigFileReport | undefined }> {
	const { config } = (await t.host.registry(ServerRuntime, context)).value;
	const result = await config.check(within("the check", context));
	return { checked: result.checked, file: result.files.find(({ name }) => name === FILE) };
}

const ANNAS: StoredChanges = {
	"pi.terminals.new-terminal": { add: ["mod+t"], remove: ["mod+shift+t"] },
	"pi.sessions.open": { add: [{ key: "mod+1", args: { session: "s1" } }] },
	"no.such.command": { remove: ["mod+0"] },
};

const POLICY: StoredChanges = { "pi.terminals.new-terminal": { remove: ["mod+t"], add: ["mod+alt+t"] } };

describe("keybindings.json through the config reader", () => {
	it("reaches a held PiKeys as it is saved, comments, trailing commas and unknown command ids read", async () => {
		await started();
		const leo = await person(t, { name: "Leo" }, context);
		await keysAre(leo, { keys: {}, admin: {} });
		const body = JSON.stringify(ANNAS, null, 2).replace(/}\n}$/, "},\n}");
		await writeFile(
			join(t.dataDir, FILE),
			`// Anna's keys\n{ "$schema": "https://pi.dev/schemas/pi-roam-keys.schema.json",\n${body.slice(1)}`,
		);
		await keysAre(leo, { keys: ANNAS, admin: {} });
		assert.deepEqual(t.errors, []);
	});

	it("applies the device policy's file apart from the Pi's, a drop-in merged into it", async () => {
		await writeFile(join(admin, FILE), JSON.stringify(POLICY));
		await mkdir(join(admin, "keybindings.d"));
		await writeFile(join(admin, "keybindings.d", "10-acme.json"), JSON.stringify({ "acme.run": { add: ["mod+r"] } }));
		await started();
		await writeFile(join(t.dataDir, FILE), JSON.stringify(ANNAS));
		await keysAre(await person(t, { name: "Leo" }, context), {
			keys: ANNAS,
			admin: { ...POLICY, "acme.run": { add: ["mod+r"] } },
		});
		assert.deepEqual(t.errors, []);
	});

	it("skips an entry that doesn't check, the others applied, and reports it; check waits for the report", async () => {
		await started();
		await writeFile(join(t.dataDir, FILE), JSON.stringify({ ...ANNAS, "acme.tools.run": { add: ["mod+nope"] } }));
		const { checked: done, file } = await checked();
		assert.equal(done, true, "the keys' reporter was heard for the checked generation");
		assert.deepEqual(file?.pending, []);
		const mine = file?.entries.filter(({ reporter }) => reporter === KEYS_REPORTER);
		assert.deepEqual(
			mine?.map(({ at, layer, status }) => ({ at, layer, status })),
			[{ at: "/acme.tools.run", layer: "pi", status: "not-applied" }],
			"the skipped entry reported at its command",
		);
		await keysAre(await owner(t, context), { keys: ANNAS, admin: {} });
		const status = await layerIs("pi", (now) => now.kind === "read", "the Pi's layer read");
		assert.deepEqual(status.kind === "read" ? Object.keys(status.skipped) : [], ["acme.tools.run"]);
		assert.deepEqual(t.errors, []);
	});

	it("has no changes from a file that isn't an object at a start, and says why to owners", async () => {
		await writeFile(join(admin, FILE), "[]");
		await started();
		await writeFile(join(t.dataDir, FILE), '"mod+k"');
		const { file } = await checked();
		assert.deepEqual(
			file?.problems.map(({ layer }) => layer).sort(),
			["admin", "pi"],
			"each layer's problem is the reader's",
		);
		await keysAre(await owner(t, context), { keys: {}, admin: {} });
		const pi = await layerIs("pi", (now) => now.kind === "unreadable", "the Pi's layer unreadable");
		assert.equal(pi.kind === "unreadable" && pi.held, false, "nothing held: no read in this process");
		const policy = await layerIs("admin", (now) => now.kind === "unreadable", "the device policy's unreadable");
		assert.equal(policy.kind === "unreadable" && policy.paths[0], join(admin, FILE));
		assert.deepEqual(t.errors, []);
	});

	it("keeps the last good changes while a running file stops being an object", async () => {
		await started();
		await writeFile(join(t.dataDir, FILE), JSON.stringify(ANNAS));
		await keysAre(await owner(t, context), { keys: ANNAS, admin: {} });
		await writeFile(join(t.dataDir, FILE), "[]");
		const pi = await layerIs("pi", (now) => now.kind === "read" && now.kept, "the Pi's layer kept");
		assert.equal(pi.kind === "read" && pi.paths[0], join(t.dataDir, FILE));
		await keysAre(await person(t, { name: "Leo" }, context), { keys: ANNAS, admin: {} });
		assert.deepEqual(t.errors, []);
	});

	it("applies a layer's last good changes while it can't be read, and reports them held", async () => {
		await started();
		await writeFile(join(admin, FILE), JSON.stringify(POLICY));
		await keysAre(await owner(t, context), { keys: {}, admin: POLICY });
		await rm(join(admin, FILE));
		await symlink(join(admin, "gone.json"), join(admin, FILE));
		const policy = await layerIs("admin", (now) => now.kind === "unreadable", "the device policy's unreadable");
		assert.equal(policy.kind === "unreadable" && policy.held, true);
		const { file } = await checked();
		const held = file?.entries.filter(({ reporter, status }) => reporter === KEYS_REPORTER && status === "held");
		assert.deepEqual(
			held?.map(({ at, layer }) => ({ at, layer })),
			[{ at: "/", layer: "admin" }],
		);
		const leo = await (await t.client(await person(t, { name: "Leo" }, context), context)).get(PiKeys, {}, context);
		await until(
			leo.admin,
			(keys) => isDeepStrictEqual(keys, POLICY),
			within("the held device policy's keys", context),
		);
		assert.deepEqual(t.errors, []);
	});

	it("drops a removed file's changes, which never come back through a later broken file", async () => {
		await started();
		await writeFile(join(t.dataDir, FILE), JSON.stringify(ANNAS));
		const anna = await owner(t, context);
		await keysAre(anna, { keys: ANNAS, admin: {} });
		await rm(join(t.dataDir, FILE));
		await keysAre(anna, { keys: {}, admin: {} });
		await layerIs("pi", (now) => now.kind === "absent", "the Pi's layer absent");
		await writeFile(join(t.dataDir, FILE), "[]");
		const pi = await layerIs("pi", (now) => now.kind === "unreadable", "the Pi's layer unreadable");
		assert.equal(pi.kind === "unreadable" && pi.held, false, "the removed file's changes are gone");
		await keysAre(anna, { keys: {}, admin: {} });
		assert.deepEqual(t.errors, []);
	});

	it("shows a key by its text in pi-roam config, never its args, also in a skipped entry", async () => {
		await started();
		const entries = {
			"pi.sessions.open": { add: [{ key: "mod+1", args: { token: MARKER } }] },
			"acme.tools.run": { add: [{ key: "mod+nope", args: { token: MARKER } }], remove: ["mod+shift+r"] },
		};
		await writeFile(join(t.dataDir, FILE), JSON.stringify(entries));
		const { file } = await checked();
		assert.ok(file !== undefined);
		assert.doesNotMatch(JSON.stringify(file), new RegExp(MARKER), "nothing of args in --json or the tool's report");
		assert.doesNotMatch(configReportLines([file]).join("\n"), new RegExp(MARKER), "nor in the text");
		assert.deepEqual(file.layers.find(({ layer }) => layer === "pi")?.leaves, [
			{ at: "/pi.sessions.open/add/0", value: "mod+1 (with args)" },
			{ at: "/acme.tools.run/add/0", value: "(not a key)" },
			{ at: "/acme.tools.run/remove", value: ["mod+shift+r"] },
		]);
		assert.deepEqual(t.errors, []);
	});

	it("shows how each layer stands to owners only", async () => {
		await started();
		await writeFile(join(t.dataDir, FILE), JSON.stringify(ANNAS));
		const pi = await layerIs("pi", (now) => now.kind === "read", "the Pi's layer read");
		assert.deepEqual(pi, { kind: "read", paths: [join(t.dataDir, FILE)], kept: false, skipped: {} });
		assert.deepEqual(await layerIs("admin", () => true, "the device policy's layer"), { kind: "absent" });
		await assert.rejects(
			(await t.client(await person(t, { name: "Leo" }, context), context)).get(PiKeysFile, {}, context),
			(error) => isChordError(error) && error.code === "forbidden",
			"the paths and the problems are the owners' only",
		);
		assert.deepEqual(t.errors, []);
	});
});
