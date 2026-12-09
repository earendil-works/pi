// Files on the server (`files-object.ts`, `download.ts`, `places.ts`), on p4's real server with This device in the mode
// the process's `P4_LOCAL_PI_ENV` picks (the gates run this file in both). Pins: the machine rule on every member and
// on the route (a person with Use is let in; Use withheld refuses with the rule's message; Use withdrawn while held
// ends the hold and a running download); never anyone but a person; Pi's data folder refused, also through a link, and
// left out of its parent's listing and search, in any spelling (macOS's Data volume); a search's files relative to its
// folder (ERNDL-710); a folder's entries folders first, then by
// name, a page at a time; a file read as text up to the limit, else only its size; the home folder; the route's ranges,
// its single-use URL (signed in as the calling sign-in, for its file only), its 400 and 404.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FileEntry,
	Files,
	type FilesCursor,
	type Host,
	isChordError,
	type MachineId,
	type P4Principal,
	type Reference,
	type SignInId,
	ThisDevice,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { OneThing, SignIns } from "@earendil-works/p4/v1/server";
import { person, type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { NO_PARENT } from "../../things/tables.ts";
import { BY, type Person, refused } from "../../things/test/kind-server.ts";
import { downloadPath, FILES_PAGE, FILES_TEXT_MAX } from "../contract.ts";

let server: TestServer;
/** Pi's workspace. */
let pi: WorkspaceId;
/** This device's thing. */
let device: MachineId;
/** A folder of the case's own on This device, resolved. */
let dir: string;

beforeEach(async () => {
	server = await testServer({}, context);
	await server.host.root(async (ctx) => {
		const things = await ctx.get(ThingsStore, {});
		pi = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, ctx)).items[0]!.workspace;
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing implements the machine interface.
		device = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
	}, context);
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-files-")));
});

afterEach(async () => {
	await server.close(context);
	await rm(dir, { recursive: true, force: true });
});

/** A person put into Pi, with Use on This device there. */
const someone = (name = "Ann") => person(server, { name, in: [pi] }, context);

/** Gives `who` Use on This device in Pi (Participant there), or only Read (Viewer: no Use). */
async function use(who: P4Principal & { kind: "person" }, gives: boolean): Promise<void> {
	await server.host.root(async (ctx) => {
		const things = await ctx.get(ThingsStore, {});
		const party = { kind: "person", person: who.person } as const;
		const role = gives ? "participant" : "viewer";
		await things.setRole({ workspace: pi, thing: device, party, role, source: BY, by: BY }, ctx);
	}, context);
}

/** `who`'s client and its `Files` on This device in Pi. */
async function filesOf(who: P4Principal): Promise<{ client: Host<P4Principal>; files: Reference<typeof Files> }> {
	const client = await server.client(who, context);
	return { client, files: await client.get(Files, { workspace: pi, machine: device }, context) };
}

/** A check of a refusal's code and its message's key, for `assert.rejects`. */
function refusal(code: string, key: string): (error: unknown) => boolean {
	return (error) => {
		if (!isChordError(error) || error.code !== code) return false;
		// The details are the refusal's own: `{ message }` as the plugin built it (a message as data).
		const details = error.details as { readonly message?: { readonly key?: string } } | undefined;
		return details?.message?.key === key;
	};
}

/** The names of `entries`. */
const names = (entries: readonly FileEntry[]) => entries.map((entry) => entry.name);

/** `who` with a real sign-in of the sign-in plugin's (a single-use address signs in as one). */
async function signedIn(who: Person): Promise<Person & { readonly signIn: SignInId }> {
	const { signIn } = await server.host.root(
		async (ctx) =>
			(await ctx.get(SignIns, {})).issue(
				{
					person: who.person,
					name: who.name,
					provider: "test",
					subject: who.person,
					label: "test",
					kind: "browser",
				},
				ctx,
			),
		context,
	);
	return { ...who, signIn };
}

/** Runs `fn` with `who`'s `Files` on This device in Pi, held as `who` on the server. */
function as<T>(who: Person, fn: (files: Reference<typeof Files>, ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
	return server.host.root(async (ctx) => fn(await ctx.get(Files, { workspace: pi, machine: device }), ctx), context, {
		principal: who,
	});
}

/** A GET of `path` on the server with `headers`. */
const get = (path: string, headers: Record<string, string> = {}) =>
	fetch(`http://127.0.0.1:${server.port}${path}`, { headers });

/** The download route's address for `path` of This device in Pi. */
const route = (path: string) => downloadPath(pi, device, path);

describe("the machine rule", () => {
	it("lets a person with Use on the machine in", async () => {
		await writeFile(join(dir, "a.txt"), "hello");
		const { files } = await filesOf(await someone());
		assert.equal((await files.info({ path: join(dir, "a.txt") }, context)).kind, "file");
		assert.deepEqual(names((await files.entries({ path: dir }, context)).entries), ["a.txt"]);
		assert.deepEqual(await files.read({ path: join(dir, "a.txt") }, context), {
			kind: "text",
			text: "hello",
			size: 5,
		});
		assert.match((await files.download({ path: join(dir, "a.txt") }, context)).url, /^\/x\/pi\.files\/download\//);
		// The machine's home as its host gives it: the server's `home` (a folder in the test's own root).
		assert.equal(await files.home({}, context), await realpath(server.home), "the home is the server's home");
	});

	it("refuses a person whose Use is withheld with the rule's message", async () => {
		const ann = await someone();
		await use(ann, false);
		const client = await server.client(ann, context);
		await assert.rejects(
			client.get(Files, { workspace: pi, machine: device }, context),
			refusal("forbidden", "noUse"),
			"a person without Use is refused",
		);
	});

	it("refuses a person not let in on the machine there", async () => {
		const ann = await person(server, { name: "Ann" }, context);
		const client = await server.client(ann, context);
		await refused(client.get(Files, { workspace: pi, machine: device }, context), "forbidden", "notHere");
	});

	it("ends the hold when Use is withdrawn while held", async () => {
		const ann = await someone();
		const { files } = await filesOf(ann);
		await use(ann, false);
		await until(files.state, (state) => state.kind === "failed", within("the hold to fail", context));
		await assert.rejects(files.entries({ path: dir }, context));
	});

	it("refuses anyone but a person", async () => {
		const client = await server.client({ kind: "server" }, context);
		await assert.rejects(client.get(Files, { workspace: pi, machine: device }, context), "the server is refused");
	});

	it("refuses the route without Use", async () => {
		await writeFile(join(dir, "a.txt"), "hello");
		const ann = await someone();
		await use(ann, false);
		const response = await get(route(join(dir, "a.txt")), { authorization: `Bearer ${server.token(ann)}` });
		assert.equal(response.status, 403);
	});

	it("ends a running download when Use is withdrawn", async () => {
		const size = 64 * 1024 * 1024;
		await writeFile(join(dir, "big.bin"), new Uint8Array(size));
		const ann = await someone();
		const response = await get(route(join(dir, "big.bin")), { authorization: `Bearer ${server.token(ann)}` });
		assert.equal(response.status, 200);
		const reader = response.body!.getReader();
		let read = (await reader.read()).value?.byteLength ?? 0;
		await use(ann, false);
		const ended = await (async () => {
			try {
				for (;;) {
					const { done, value } = await reader.read();
					if (done) return "whole";
					read += value.byteLength;
				}
			} catch {
				return "cut";
			}
		})();
		assert.equal(ended, "cut", "the download ends");
		assert.ok(read < size, "before its end");
	});
});

describe("Pi's data folder", () => {
	it("is refused on every member", async () => {
		const { files } = await filesOf(await someone());
		const data = await realpath(server.dataDir);
		await assert.rejects(
			files.entries({ path: data }, context),
			refusal("invalid", "hidden"),
			"the data folder is refused",
		);
		await refused(files.info({ path: join(data, "plugins") }, context), "invalid", "hidden");
		await refused(files.read({ path: join(data, "plugins") }, context), "invalid", "hidden");
		await refused(files.download({ path: data }, context), "invalid", "hidden");
		await refused(files.search({ folder: data, query: "plugins" }, context), "invalid", "hidden");
		await refused(files.complete({ folder: data, prefix: "" }, context), "invalid", "hidden");
	});

	it("is refused through a link", async () => {
		await symlink(await realpath(server.dataDir), join(dir, "data"));
		const { files } = await filesOf(await someone());
		await assert.rejects(
			files.entries({ path: join(dir, "data") }, context),
			refusal("invalid", "hidden"),
			"the data folder is refused through a link",
		);
		await refused(files.info({ path: join(dir, "data") }, context), "invalid", "hidden");
		// ERNDL-710: typing the link's path in a completion reaches nothing either.
		await refused(files.complete({ folder: join(dir, "data"), prefix: "" }, context), "invalid", "hidden");
		const response = await get(route(join(dir, "data")), {
			authorization: `Bearer ${server.token(await someone("Ben"))}`,
		});
		assert.equal(response.status, 404);
	});

	it("is refused through macOS's Data-volume spelling", { skip: process.platform !== "darwin" }, async () => {
		const { files } = await filesOf(await someone());
		const alias = `/System/Volumes/Data${await realpath(server.dataDir)}`;
		await assert.rejects(
			files.entries({ path: alias }, context),
			refusal("invalid", "hidden"),
			"the data folder is refused in its other spelling",
		);
	});

	it("is left out of its parent's listing", async () => {
		const data = await realpath(server.dataDir);
		const parent = data.slice(0, data.lastIndexOf("/"));
		const { files } = await filesOf(await someone());
		const listed: string[] = [];
		let after: FilesCursor | undefined;
		do {
			const page = await files.entries({ path: parent, ...(after === undefined ? {} : { after }) }, context);
			listed.push(...page.entries.map((entry) => entry.path));
			after = page.next;
		} while (after !== undefined);
		assert.ok(!listed.includes(data), "no data folder");
	});

	it("is left out of its parent's completion", async () => {
		const data = await realpath(server.dataDir);
		const parent = data.slice(0, data.lastIndexOf("/"));
		const name = data.slice(data.lastIndexOf("/") + 1);
		const { files } = await filesOf(await someone());
		const found = await files.complete({ folder: parent, prefix: name }, context);
		assert.ok(!found.entries.some((entry) => entry.name === name), "no data folder");
	});

	it("is left out of its parent's search", async () => {
		const data = await realpath(server.dataDir);
		const parent = data.slice(0, data.lastIndexOf("/"));
		const name = data.slice(data.lastIndexOf("/") + 1);
		const { files } = await filesOf(await someone());
		const found = await files.search({ folder: parent, query: name }, context);
		assert.ok(!found.files.some(({ path }) => path === name || path.startsWith(`${name}/`)), "no data folder");
	});
});

// ERNDL-710: the `file` mention type's source.
describe("a search", () => {
	it("answers the files below a folder best matching the query, their paths relative to it", async () => {
		await mkdir(join(dir, "src"));
		await writeFile(join(dir, "src", "deploy.ts"), "");
		await writeFile(join(dir, "notes.md"), "");
		const { files } = await filesOf(await someone());
		const found = await files.search({ folder: dir, query: "deploy" }, context);
		assert.deepEqual(
			found.files.map(({ path, kind }) => [path, kind]),
			[["src/deploy.ts", "file"]],
		);
		assert.equal(found.partial, false);
	});
});

describe("a folder's entries", () => {
	it("are folders first, then by name", async () => {
		await mkdir(join(dir, "b"));
		await mkdir(join(dir, "Z"));
		await writeFile(join(dir, "a.txt"), "");
		await writeFile(join(dir, "C.txt"), "");
		await symlink(join(dir, "b"), join(dir, "link"));
		const { files } = await filesOf(await someone());
		const { entries, next } = await files.entries({ path: dir }, context);
		assert.deepEqual(
			names(entries),
			["Z", "b", "C.txt", "a.txt", "link"],
			"the folders come before the files, each by name",
		);
		assert.deepEqual(
			entries.map((entry) => entry.kind),
			["directory", "directory", "file", "file", "symlink"],
		);
		assert.equal(next, undefined);
	});

	it("come a page at a time, each after the last one's place", async () => {
		await mkdir(join(dir, "zz"));
		const made = Array.from({ length: FILES_PAGE + 10 }, (_, i) => `f${String(i).padStart(4, "0")}`);
		for (const name of made) await writeFile(join(dir, name), "");
		const { files } = await filesOf(await someone());
		const first = await files.entries({ path: dir }, context);
		assert.equal(first.entries.length, FILES_PAGE);
		assert.equal(first.entries[0]!.name, "zz", "the folder first");
		assert.deepEqual(first.next, { folder: false, name: made[FILES_PAGE - 2] });
		const second = await files.entries({ path: dir, after: first.next }, context);
		assert.deepEqual(names(second.entries), made.slice(FILES_PAGE - 1), "the second page starts after the first");
		assert.equal(second.next, undefined);
	});

	it("are refused for a file", async () => {
		await writeFile(join(dir, "a.txt"), "");
		const { files } = await filesOf(await someone());
		await refused(files.entries({ path: join(dir, "a.txt") }, context), "invalid", "notFolder");
	});
});

describe("a file's content", () => {
	it("is its text up to the limit", async () => {
		const text = "é".repeat(FILES_TEXT_MAX / 2);
		await writeFile(join(dir, "full.txt"), text);
		const { files } = await filesOf(await someone());
		assert.deepEqual(
			await files.read({ path: join(dir, "full.txt") }, context),
			{ kind: "text", text, size: FILES_TEXT_MAX },
			"a text of the limit is shown",
		);
	});

	it("is only its size past the limit, or when it is no text", async () => {
		await writeFile(join(dir, "large.txt"), "a".repeat(FILES_TEXT_MAX + 1));
		await writeFile(join(dir, "nul.bin"), new Uint8Array([104, 0, 105]));
		await writeFile(join(dir, "latin1.txt"), new Uint8Array([0xe9]));
		const { files } = await filesOf(await someone());
		assert.deepEqual(await files.read({ path: join(dir, "large.txt") }, context), {
			kind: "download",
			size: FILES_TEXT_MAX + 1,
		});
		assert.deepEqual(
			await files.read({ path: join(dir, "nul.bin") }, context),
			{ kind: "download", size: 3 },
			"a file with NUL is downloaded",
		);
		assert.deepEqual(await files.read({ path: join(dir, "latin1.txt") }, context), { kind: "download", size: 1 });
	});

	it("is read through a link, the link resolved", async () => {
		await writeFile(join(dir, "a.txt"), "hello");
		await symlink(join(dir, "a.txt"), join(dir, "link"));
		const { files } = await filesOf(await someone());
		assert.deepEqual(
			await files.info({ path: join(dir, "link") }, context),
			await files.info({ path: join(dir, "a.txt") }, context),
		);
		assert.equal((await files.read({ path: join(dir, "link") }, context)).kind, "text");
	});
});

describe("the download route", () => {
	it("answers the file, a range, and 416 past its end", async () => {
		await writeFile(join(dir, "a.txt"), "0123456789");
		const auth = { authorization: `Bearer ${server.token(await someone())}` };
		const whole = await get(route(join(dir, "a.txt")), auth);
		assert.equal(whole.status, 200);
		assert.equal(await whole.text(), "0123456789");
		assert.match(whole.headers.get("content-disposition") ?? "", /attachment; filename="a.txt"/);
		const part = await get(route(join(dir, "a.txt")), { ...auth, range: "bytes=2-4" });
		assert.equal(part.status, 206);
		assert.equal(await part.text(), "234");
		const past = await get(route(join(dir, "a.txt")), { ...auth, range: "bytes=20-" });
		assert.equal(past.status, 416);
	});

	it("is signed in once by the address `download` answers", async () => {
		await writeFile(join(dir, "a.txt"), "hello");
		const ann = await signedIn(await someone());
		const { url } = await as(ann, (files, ctx) => files.download({ path: join(dir, "a.txt") }, ctx));
		const first = await get(url);
		assert.equal(first.status, 200);
		assert.equal(await first.text(), "hello");
		assert.equal((await get(url)).status, 401, "used up");
	});

	it("signs the address in as the calling sign-in, not the one the object was made for", async () => {
		await writeFile(join(dir, "a.txt"), "hello");
		const ann = await someone();
		const [first, second] = [await signedIn(ann), await signedIn(ann)];
		// One object serves both sign-ins of the person: the first holds it while the second calls.
		const { url } = await as(first, () =>
			as(second, (files, ctx) => files.download({ path: join(dir, "a.txt") }, ctx)),
		);
		await server.host.root(
			async (ctx) => (await ctx.get(SignIns, {})).revoke({ person: ann.person, signIn: first.signIn }, ctx),
			context,
		);
		assert.equal((await get(url)).status, 200, "the address is the second sign-in's");
	});

	it("is for its file only: another target in the address is refused", async () => {
		await writeFile(join(dir, "a.txt"), "hello");
		await writeFile(join(dir, "b.txt"), "other");
		const ann = await signedIn(await someone());
		const { url } = await as(ann, (files, ctx) => files.download({ path: join(dir, "a.txt") }, ctx));
		const other = url.replace("/a.txt?", "/b.txt?");
		assert.notEqual(other, url);
		assert.equal((await get(other)).status, 401, "the address signs in for a.txt only");
	});

	it("answers 400 for a malformed address and 404 for a missing file", async () => {
		const auth = { authorization: `Bearer ${server.token(await someone())}` };
		assert.equal((await get(`/x/pi.files/download/${pi}/${"m".repeat(201)}/a.txt`, auth)).status, 400);
		assert.equal((await get(route(join(dir, "missing")), auth)).status, 404);
	});
});
