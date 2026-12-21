// Files' upload (`upload.ts`, `Files.upload`, `transfer.ts`), on Pi Roam's real server with This device in the mode the
// process's `PI_ROAM_LOCAL_PI_ENV` picks (the gates run this file in both). Pins: a file lands whole, once, replacing
// one of that name, by the single-use address `upload` answers (for that target only); a body cut short lands nothing
// and leaves no temp file; Use withdrawn mid-upload ends it (403), landing nothing and leaving no temp file; the route
// refuses without Use; Pi's data folder taken like any other, also through a link; a name holding `/` or naming `..`
// refused; a landing read again by the folder's listings and by the views of the file it replaced (page audit round
// 2, M1/M2: the open file kept its old size and the listing its old rows until the page asked again).
//
// One server: each case makes its own people and folder. Only their grants change, and only the data-folder case
// uses its upload target in Pi's data folder.

import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { type ExecutionEnv, FileError, NodeExecutionEnv, OneThing } from "@earendil-works/pi-roam/v1/server";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { person, refused, type TestServer, testServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { signInBuiltIns } from "../../../test/support.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { FILES_UPLOAD_MAX, FileShown, Files, FolderListing } from "../contract.ts";
import { uploadPath } from "../own.ts";
import { land } from "../upload.ts";

let server: TestServer;
/** Pi's workspace. */
let pi: WorkspaceId;
/** This device's thing. */
let device: MachineId;
/** A folder of the case's own on This device, resolved. */
let dir: string;

before(async () => {
	server = await testServer({ leaveOut: signInBuiltIns("files"), bases: "installed" }, context);
	await server.host.root(async (ctx) => {
		const things = await thingsStore(server.host, ctx);
		pi = things.pi;
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing implements the machine interface.
		device = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
	}, context);
});

after(async () => {
	await server?.close(context);
	assert.deepEqual(server.errors, []);
});

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-files-up-")));
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

/** A person put into Pi, with Use on This device there. */
const someone = (name = "Ann") => person(server, { name, in: [pi] }, context);

/** Takes Use on This device in Pi from `who` (Viewer there: Read only). */
async function withdrawUse(who: PiRoamPrincipal & { kind: "person" }): Promise<void> {
	await server.host.root(async (ctx) => {
		const things = await thingsStore(server.host, ctx);
		const party = { kind: "person", person: who.person } as const;
		await things.setRole({ workspace: pi, thing: device, party, role: "viewer", source: BY, by: BY }, ctx);
	}, context);
}

/** The upload route's address for `name` in `folder` of This device in Pi. */
const route = (folder: string, name: string) => uploadPath(pi, device, join(folder, name));

/** `who`'s `Files.upload` answer for `name` in `folder`, called as a real sign-in of theirs (the address uses it). */
async function uploadUrl(who: PiRoamPrincipal & { kind: "person" }, folder: string, name: string): Promise<string> {
	return server.host.root(async (ctx) => {
		const issued = await (await ctx.get(SignIns, {})).issue(
			{ person: who.person, name: who.name, provider: "test", subject: who.person, label: "test", kind: "browser" },
			ctx,
		);
		return server.host.root(
			async (mine) => {
				const files = await mine.get(Files, { workspace: pi, machine: device });
				return (await files.upload({ folder, name }, mine)).url;
			},
			ctx,
			{ principal: { ...who, signIn: issued.signIn } },
		);
	}, context);
}

/** A PUT of `body` to `path` with `headers`; its status. */
async function put(path: string, body: string, headers: Record<string, string> = {}): Promise<number> {
	const response = await fetch(`http://127.0.0.1:${server.port}${path}`, { method: "PUT", body, headers });
	await response.arrayBuffer();
	return response.status;
}

/** A PUT of `path` whose body the case writes piece by piece; the request, and its response once it comes. */
function streamed(path: string, headers: Record<string, string>) {
	const request = httpRequest({ host: "127.0.0.1", port: server.port, path, method: "PUT", headers });
	const response = new Promise<IncomingMessage>((resolve, reject) => {
		request.on("response", resolve);
		request.on("error", reject);
	});
	return { request, response };
}

/** A loss that never comes. */
const NOT_LOST = new AbortController().signal;

/** This device's files with `failing` in place of some of their calls. */
function hostWith(failing: Partial<ExecutionEnv>): MachineHost {
	const env = new NodeExecutionEnv({ cwd: dir });
	// The real environment's own calls, bound to it, but those `failing` replaces.
	const wrapped = new Proxy(env, {
		get: (target, key) => {
			if (Object.hasOwn(failing, key)) return failing[key as keyof ExecutionEnv];
			const value = Reflect.get(target, key);
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
	const home = "/home/test" as MachineHost["home"];
	return { env: wrapped, hidden: [], platform: "posix", home, uploads: `${home}/uploads`, fetch };
}

/** `text` as a body of one chunk. */
async function* chunks(text: string): AsyncIterable<Uint8Array> {
	yield new TextEncoder().encode(text);
}

/** What an upload's temp file's name holds. */
const TEMP = ".pi-roam-upload-";

/** The names in the case's folder, sorted. */
const listed = async () => (await readdir(dir)).sort();

/** Resolves once the case's folder is empty; else throws `left` (what a wait that never ends prints). */
async function cleared(left: string): Promise<void> {
	if ((await listed()).length > 0) throw new Error(left);
}

describe("an upload", () => {
	it("lands whole, once, replacing a file of that name", async () => {
		await writeFile(join(dir, "a.txt"), "old");
		const url = await uploadUrl(await someone(), dir, "a.txt");
		assert.equal(await put(url, "new content"), 200);
		assert.equal(await readFile(join(dir, "a.txt"), "utf8"), "new content", "the upload landed whole");
		assert.deepEqual(await listed(), ["a.txt"], "no temp file left");
		assert.equal(await put(url, "again"), 401, "the address is used up");
		assert.equal(await readFile(join(dir, "a.txt"), "utf8"), "new content");
	});

	it("is signed in for its target only: another name in the address is refused", async () => {
		const url = await uploadUrl(await someone(), dir, "a.txt");
		const other = url.replace("/a.txt?", "/b.txt?");
		assert.notEqual(other, url);
		assert.equal(await put(other, "x"), 401, "the address signs in for a.txt only");
		assert.deepEqual(await listed(), []);
	});

	it("lands nothing from a body cut short, and leaves no temp file", async () => {
		const ann = await someone();
		const { request, response } = streamed(route(dir, "cut.bin"), {
			authorization: `Bearer ${server.token(ann)}`,
			"content-length": "1000000",
		});
		response.catch(() => {});
		request.write(Buffer.alloc(1000));
		await eventually(listed, (names) => names.some((name) => name.includes(TEMP)));
		request.destroy();
		await eventually(() => cleared("a temp file is left after a cut body"));
		assert.deepEqual(await listed(), [], "nothing landed from a cut body");
	});

	it("ends when Use is withdrawn, landing nothing", async () => {
		const ann = await someone();
		const { request, response } = streamed(route(dir, "late.bin"), {
			authorization: `Bearer ${server.token(ann)}`,
			"transfer-encoding": "chunked",
		});
		request.write(Buffer.alloc(1000));
		await eventually(listed, (names) => names.some((name) => name.includes(TEMP)));
		await withdrawUse(ann);
		let answered: IncomingMessage | undefined;
		void response.then((answer) => {
			answered = answer;
		});
		// More bytes after the loss, until one finds it.
		await eventually(() => {
			request.write(Buffer.alloc(1000));
			if (answered === undefined) throw new Error("the upload goes on after Use was withdrawn");
			return answered;
		});
		assert.equal((await response).statusCode, 403, "a withdrawn Use refuses the upload");
		request.destroy();
		await eventually(() => cleared("a temp file is left after the loss"));
		assert.deepEqual(await listed(), [], "nothing landed after the loss");
	});

	it("is refused without Use", async () => {
		const ann = await someone();
		await withdrawUse(ann);
		assert.equal(await put(route(dir, "a.txt"), "x", { authorization: `Bearer ${server.token(ann)}` }), 403);
		assert.deepEqual(await listed(), []);
	});
});

describe("a landing's readers", () => {
	it("are the folder's listings and the views of the file, which read it again", async (t) => {
		await writeFile(join(dir, "a.txt"), "old");
		const ann = await someone();
		const client = await server.client(ann, context);
		t.after(() => client.close(context));
		const listing = await client.get(
			FolderListing,
			{ workspace: pi, machine: device, path: dir, folders: false, hidden: true, screen: "s1" },
			context,
		);
		const shown = await client.get(FileShown, { workspace: pi, machine: device, path: join(dir, "a.txt") }, context);
		// Followed for the whole case, as an open pane follows them.
		const rows = await listing.entries.watch(context);
		rows.start(async () => {});
		const entry = await shown.entry.watch(context);
		entry.start(async () => {});
		await until(listing.entries, (value) => value?.rows.length === 1, within("the listing", context));
		await until(shown.entry, (value) => value?.kind === "found", within("the file", context));
		assert.equal(await put(await uploadUrl(ann, dir, "b.txt"), "new"), 200);
		await until(
			listing.entries,
			(value) => value?.rows.map((row) => row.name).join() === "a.txt,b.txt",
			within("the new file listed", context),
		);
		assert.equal(await put(await uploadUrl(ann, dir, "a.txt"), "replaced"), 200);
		await until(
			shown.entry,
			(value) => value?.kind === "found" && value.entry.size === "replaced".length,
			within("the replaced file's new size", context),
		);
		await rows.stop();
		await entry.stop();
	});
});

describe("an upload's size and name", () => {
	it("lands a body past the default 1 MiB limit whole", async () => {
		const ann = await someone();
		const body = "x".repeat(2 * 1024 * 1024);
		const status = await put(route(dir, "big.txt"), body, { authorization: `Bearer ${server.token(ann)}` });
		assert.equal(status, 200, "a 2 MiB upload is taken");
		assert.equal((await readFile(join(dir, "big.txt"), "utf8")).length, body.length, "a 2 MiB upload lands whole");
	});

	it("refuses a body declared past 2 GiB (413), leaving the target as it was and no temp file", async () => {
		await writeFile(join(dir, "a.txt"), "old");
		const ann = await someone();
		const { request, response } = streamed(route(dir, "a.txt"), {
			authorization: `Bearer ${server.token(ann)}`,
			"content-length": String(FILES_UPLOAD_MAX + 1),
		});
		request.write(Buffer.alloc(10));
		assert.equal((await response).statusCode, 413, "a body past 2 GiB is refused");
		request.destroy();
		await eventually(async () => {
			const names = await listed();
			if (names.length !== 1) throw new Error("a temp file is left after a refused body");
			return names;
		});
		assert.equal(await readFile(join(dir, "a.txt"), "utf8"), "old");
	});

	it("lands a name of 255 bytes, the longest a folder takes", async () => {
		const ann = await someone();
		const name = `${"n".repeat(251)}.txt`;
		const status = await put(route(dir, name), "long", { authorization: `Bearer ${server.token(ann)}` });
		assert.equal(status, 200, "a 255-byte name is taken");
		assert.deepEqual(await listed(), [name], "a 255-byte name lands");
	});
});

describe("landing", () => {
	it("is done once renamed: a failing flush of the folder is reported, never refused", async (t) => {
		await writeFile(join(dir, "a.txt"), "old");
		const errors = t.mock.method(console, "error", () => {});
		const at = hostWith({ flushDir: async () => ({ ok: false, error: new FileError("unknown", "flush failed") }) });
		await land(at, { folder: dir, path: join(dir, "a.txt") }, chunks("new"), NOT_LOST, context);
		assert.equal(await readFile(join(dir, "a.txt"), "utf8"), "new", "the file landed though the flush failed");
		assert.ok(errors.mock.calls.some((call) => String(call.arguments[0]).includes("was not flushed")));
	});

	it("reports a temp file it could not remove", async (t) => {
		const errors = t.mock.method(console, "error", () => {});
		const at = hostWith({
			appendFile: async () => ({ ok: false, error: new FileError("unknown", "append failed") }),
			remove: async () => ({ ok: false, error: new FileError("unknown", "remove failed") }),
		});
		await assert.rejects(land(at, { folder: dir, path: join(dir, "a.txt") }, chunks("new"), NOT_LOST, context));
		assert.ok(
			errors.mock.calls.some((call) => String(call.arguments[0]).includes("was not removed")),
			"a failed removal of the temp file is reported",
		);
	});
});

describe("where an upload goes", () => {
	it("may be Pi's data folder, also through a link", async () => {
		const data = await realpath(server.dataDir);
		await symlink(data, join(dir, "data"));
		const url = await uploadUrl(await someone(), join(dir, "data"), "files-upload.txt");
		assert.equal(await put(url, "landed"), 200);
		assert.equal(await readFile(join(data, "files-upload.txt"), "utf8"), "landed");
	});

	it("is a name in the folder: no `/` or `\\`, never `..`", async (t) => {
		const ann = await someone();
		const client = await server.client(ann, context);
		t.after(() => client.close(context));
		const files = await client.get(Files, { workspace: pi, machine: device }, context);
		await assert.rejects(files.upload({ folder: dir, name: ".." }, context), "a name naming `..` is refused");
		await refused(files.upload({ folder: dir, name: "a/b" }, context), "invalid");
		await assert.rejects(
			files.upload({ folder: dir, name: "a\\b" }, context),
			"a name with `\\` is refused: the address can't carry it",
		);
		const auth = { authorization: `Bearer ${server.token(ann)}` };
		assert.equal(await put(`${uploadPath(pi, device, dir)}/a%2Fb`, "x", auth), 400, "a name with `/` is refused");
	});
});
