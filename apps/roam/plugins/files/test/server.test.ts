// Files on the server (`files-object.ts`, `files-admission.ts`, `download.ts`, `places.ts`), on Pi Roam's real server
// with This device in the mode the process's `PI_ROAM_LOCAL_PI_ENV` picks (the gates run this file in both). Pins: what
// a person reaches on every member and on the route (a person with Use is let in anywhere; one with Read alone is let
// in with none of Pi's folders and makes no folder; one let in on nothing is refused with the rule's message; their
// access taken away while held ends the hold, Use taken back to Read a running download); a participant of a session,
// Read alone there, reaches the session's folder and its uploads folder and nothing else (a member refused, a listing
// or a shown path failing, the route 403; a link inside leading out refused, its target there or not; an upload
// refused; an attachment landing only at the address `attach` answered, never with a bearer, never over a file, two of
// one name as two files), and the session's move empties a listing of the folder it left; never anyone but a person; a
// folder made with the missing ones on its way, placed, one there kept, refused where a file is on its way, what of its
// way is there told first (`nearestFolder`: through links, `..` taken away, refused where nothing could be made), both
// refused for a path another system spells; Pi's data folder listed, read, searched, completed and downloaded like any
// other, also through a link; a search's files relative to its folder (ERNDL-710); a folder's listing (`FolderListing`)
// folders first, then by name, hidden entries left out but a project's dotfiles (all with `hidden`), More widening it
// with no read (page audit round 2, M1: each page read and sorted the folder again), a failed read its status's
// failure, never an empty folder, read again at `refresh`; what a shown path names (`FileShown`), a path not there its
// failure until a `refresh` finds it; a file read as text up to the limit, else only its size; the home folder,
// followed (a failure its value); the route's ranges, its single-use URL (signed in as the calling sign-in, for its
// file only), one asked to last an hour serving every request (a player's ranged reads), media typed by its name and
// everything else as bytes, its 400 and 404; the page route: an HTML file inline under a CSP of its own (sandboxed, its
// styles only, framed by the page's origin), signed in by the address `page` answers for every request within the hour,
// `page` refused for a file that isn't HTML and the route's 404 for one.
//
// One server for the file's cases: each case works in a folder of its own and with people of its own (Use given or
// withheld per person), and what they share (Pi, This device, Pi's data folder) none of them changes.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type Host,
	isChordError,
	lastName,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type SignInId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	person,
	refused,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { RELAY_HEADER, SECRET, SHELL } from "../../../test/plugins/relay-probe/server.ts";
import { agentThingOf } from "../../../test/sessions-server.ts";
import { BY, type Person } from "../../../test/things/kind-server.ts";
import {
	FILES_PAGE,
	FILES_TEXT_MAX,
	type FileEntry,
	FileShown,
	Files,
	type FolderEntry,
	FolderListing,
	type FolderRead,
} from "../contract.ts";
import { fileSearch } from "../file-source.ts";
import { downloadPath, pagePath, uploadPath } from "../own.ts";

/** A test relay framed by a shell, as the Radius plugin's relay is (`test/plugins/relay-probe`). */
const RELAY_PROBE = fileURLToPath(new URL("../../../test/plugins/relay-probe/", import.meta.url));

let server: TestServer;
/** Pi's workspace. */
let pi: WorkspaceId;
/** This device's thing. */
let device: MachineId;
/** A folder of the case's own on This device, resolved. */
let dir: string;

before(async () => {
	server = await testServer({ plugins: [RELAY_PROBE] }, context);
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
});

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-files-")));
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

/** A person put into Pi, with Use on This device there (an Editor of Pi: Use is an Editor's). */
const someone = (name = "Ann") => person(server, { name, in: [pi] }, context);

/** Takes Use on This device in Pi from `who`, leaving Read (a row on the machine: Viewer). */
async function readOnly(who: PiRoamPrincipal & { kind: "person" }): Promise<void> {
	await machineRole(who, "viewer");
}

/** Gives `who` `role` on This device in Pi (`none`: nothing of it). */
async function machineRole(who: PiRoamPrincipal & { kind: "person" }, role: "viewer" | "none") {
	await server.host.root(async (ctx) => {
		const things = await thingsStore(server.host, ctx);
		const party = { kind: "person", person: who.person } as const;
		await things.setRole({ workspace: pi, thing: device, party, role, source: BY, by: BY }, ctx);
	}, context);
}

/** `who`'s client and its `Files` on This device in Pi. */
async function filesOf(
	who: PiRoamPrincipal,
): Promise<{ client: Host<PiRoamPrincipal>; files: Reference<typeof Files> }> {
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

/** Which entries a listing holds: only folders (`folders`), hidden ones too (`hidden`). */
type Shown = { readonly folders: boolean; readonly hidden: boolean };

/** A listing's entries as the Files pane holds them at first: every kind, hidden ones left out. */
const PANE: Shown = { folders: false, hidden: false };

/** `who`'s listing of folder `path` on This device in Pi (the entries `shown` names), on a screen of its own. */
async function listingOf(who: PiRoamPrincipal, path: string, shown = PANE): Promise<Reference<typeof FolderListing>> {
	const client = await server.client(who, context);
	return client.get(FolderListing, { workspace: pi, machine: device, path, ...shown, screen: "s1" }, context);
}

/**
 * A listing once its read ended: its status, and its rows as that read left them (the rows read first: the status
 * tells how the read of the rows a holder follows stands).
 */
async function listed(
	listing: Reference<typeof FolderListing>,
): Promise<{ status: FolderRead; rows: readonly FolderEntry[]; moreAfter: boolean }> {
	const entries = await until(listing.entries, (value) => value !== undefined, within("the rows", context));
	const status = await until(
		listing.status,
		(value) => value !== undefined && value.kind !== "reading",
		within("the read", context),
	);
	return { status, rows: entries.rows, moreAfter: entries.moreAfter };
}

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
function as<T>(who: Person, fn: (files: Reference<typeof Files>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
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
		const ann = await someone();
		const { files } = await filesOf(ann);
		assert.equal((await files.info({ path: join(dir, "a.txt") }, context)).kind, "file");
		assert.deepEqual(names((await listed(await listingOf(ann, dir))).rows), ["a.txt"]);
		assert.deepEqual(await files.read({ path: join(dir, "a.txt") }, context), {
			kind: "text",
			text: "hello",
			size: 5,
		});
		assert.match((await files.download({ path: join(dir, "a.txt") }, context)).url, /^\/x\/pi\.files\/download\//);
		// The machine's home as its host gives it: the server's `home` (a folder in the test's own root).
		const home = await until(files.home, (value) => value !== undefined, within("the home", context));
		assert.deepEqual(
			home?.kind === "found" ? home.home : home,
			await realpath(server.home),
			"the home is the server's home",
		);
		// Its scratch root beside its uploads folder (`scratchRootOf`), as the keeper makes scratch folders in it.
		assert.equal(home?.kind === "found" ? lastName(home.scratch) : home, "scratch");
	});

	it("lets a person with Read alone in, with none of Pi's folders: every path refused, no upload, no folder made", async () => {
		await writeFile(join(dir, "a.txt"), "hello");
		const ann = await someone();
		await readOnly(ann);
		const { files } = await filesOf(ann);
		const access = await until(files.access, (value) => value !== undefined, within("the access", context));
		assert.equal(access?.kind, "read");
		await assert.rejects(files.info({ path: join(dir, "a.txt") }, context), refusal("forbidden", "outsideFolders"));
		await assert.rejects(files.upload({ folder: dir, name: "b.txt" }, context), refusal("forbidden", "viewOnly"));
		await assert.rejects(files.makeFolder({ path: join(dir, "new") }, context), refusal("forbidden", "makeNeedsUse"));
		await assert.rejects(
			files.nearestFolder({ path: join(dir, "new") }, context),
			refusal("forbidden", "makeNeedsUse"),
		);
		await assert.rejects(stat(join(dir, "new")), { code: "ENOENT" }, "nothing made");
	});

	it("refuses a person let in on nothing of the machine with the rule's message", async () => {
		const ann = await someone();
		await machineRole(ann, "none");
		const client = await server.client(ann, context);
		await assert.rejects(
			client.get(Files, { workspace: pi, machine: device }, context),
			refusal("forbidden", "notHere"),
			"a person without Use or Read is refused",
		);
	});

	it("refuses a person not let in on the machine there", async () => {
		const ann = await person(server, { name: "Ann" }, context);
		const client = await server.client(ann, context);
		await refused(client.get(Files, { workspace: pi, machine: device }, context), "forbidden", "notHere");
	});

	it("ends the hold when the machine is taken away while held", async () => {
		const ann = await someone();
		const { files } = await filesOf(ann);
		await machineRole(ann, "none");
		await until(files.state, (state) => state.kind === "failed", within("the hold to fail", context));
		await assert.rejects(files.info({ path: dir }, context));
	});

	it("refuses a path outside once Use is taken back to Read while held", async () => {
		await writeFile(join(dir, "a.txt"), "hello");
		const ann = await someone();
		const { files } = await filesOf(ann);
		assert.equal((await files.info({ path: join(dir, "a.txt") }, context)).kind, "file");
		await readOnly(ann);
		await until(files.access, (value) => value?.kind === "read", within("Read alone", context));
		await assert.rejects(files.info({ path: join(dir, "a.txt") }, context), refusal("forbidden", "outsideFolders"));
	});

	it("refuses anyone but a person", async () => {
		const client = await server.client({ kind: "server" }, context);
		await assert.rejects(client.get(Files, { workspace: pi, machine: device }, context), "the server is refused");
	});

	it("refuses the route without Use", async () => {
		await writeFile(join(dir, "a.txt"), "hello");
		const ann = await someone();
		await readOnly(ann);
		const response = await get(route(join(dir, "a.txt")), { authorization: `Bearer ${server.token(ann)}` });
		assert.equal(response.status, 403);
	});

	it("ends a running download when Use is taken back to Read", async () => {
		const size = 64 * 1024 * 1024;
		await writeFile(join(dir, "big.bin"), new Uint8Array(size));
		const ann = await someone();
		const response = await get(route(join(dir, "big.bin")), { authorization: `Bearer ${server.token(ann)}` });
		assert.equal(response.status, 200);
		const reader = response.body!.getReader();
		let read = (await reader.read()).value?.byteLength ?? 0;
		await readOnly(ann);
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

// Mario: Files goes anywhere the person's Use on the machine reaches, Pi's own data folder too.
describe("Pi's data folder", () => {
	it("is listed, read, searched and completed like any folder, also through a link", async () => {
		const data = await realpath(server.dataDir);
		await writeFile(join(data, "files-note.txt"), "inside");
		await symlink(data, join(dir, "data"));
		const ann = await someone();
		const { files } = await filesOf(ann);
		assert.ok(names((await listed(await listingOf(ann, data))).rows).includes("files-note.txt"));
		assert.ok(names((await listed(await listingOf(ann, join(dir, "data")))).rows).includes("files-note.txt"));
		assert.equal((await files.info({ path: join(dir, "data") }, context)).path, data, "the link resolved");
		assert.deepEqual(await files.read({ path: join(data, "files-note.txt") }, context), {
			kind: "text",
			text: "inside",
			size: 6,
		});
		const found = await files.search({ folder: data, query: "files-note" }, context);
		assert.ok(found.files.some(({ path }) => path === "files-note.txt"));
		const completed = await files.complete({ folder: data, prefix: "files-n" }, context);
		assert.deepEqual(completed.entries, [{ name: "files-note.txt", kind: "file" }]);
	});

	it("is in its parent's listing", async () => {
		const data = await realpath(server.dataDir);
		const parent = dirname(data);
		const listing = await listingOf(await someone(), parent, { folders: true, hidden: true });
		let shown = await listed(listing);
		while (shown.moreAfter) {
			await listing.more({}, context);
			shown = {
				...shown,
				...(await until(listing.entries, (value) => value !== undefined, within("more", context))),
			};
		}
		assert.ok(shown.rows.some((row) => row.path === data));
	});

	it("downloads its files through the route", async () => {
		const data = await realpath(server.dataDir);
		await writeFile(join(data, "files-note.txt"), "inside");
		const response = await get(route(join(data, "files-note.txt")), {
			authorization: `Bearer ${server.token(await someone())}`,
		});
		assert.equal(response.status, 200);
		assert.equal(await response.text(), "inside");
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

describe("a placed folder", () => {
	it("is the folder as the machine spells it: `folder` and `complete`'s answer, a link resolved, a typed spelling joined", async () => {
		const { files } = await filesOf(await someone());
		await mkdir(join(dir, "src"));
		await writeFile(join(dir, "src", "app.ts"), "");
		await symlink(join(dir, "src"), join(dir, "linked"));
		assert.equal(await files.folder({ path: `${dir}/./src/` }, context), join(dir, "src"));
		assert.equal(await files.folder({ path: join(dir, "linked") }, context), join(dir, "src"));
		const completed = await files.complete({ folder: `${dir}/linked/`, prefix: "ap" }, context);
		assert.deepEqual(completed, {
			folder: join(dir, "src"),
			entries: [{ name: "app.ts", kind: "file" }],
			partial: false,
		});
		await refused(files.folder({ path: join(dir, "missing") }, context), "invalid", "notFound");
		await refused(files.folder({ path: join(dir, "src", "app.ts") }, context), "invalid", "notFolder");
	});
});

describe("a made folder", () => {
	it("is made with every missing folder on its way, answered placed; one there already is kept", async () => {
		const { files } = await filesOf(await someone());
		await mkdir(join(dir, "src"));
		await writeFile(join(dir, "src", "app.ts"), "");
		await symlink(join(dir, "src"), join(dir, "linked"));
		assert.equal(await files.makeFolder({ path: `${dir}/linked/a/b/` }, context), join(dir, "src", "a", "b"));
		assert.ok((await stat(join(dir, "src", "a", "b"))).isDirectory(), "made through the link");
		assert.equal(await files.makeFolder({ path: join(dir, "src") }, context), join(dir, "src"));
		assert.deepEqual(await readdir(join(dir, "src")), ["a", "app.ts"], "what was there kept");
	});

	it("is refused where a file is on its way", async () => {
		const { files } = await filesOf(await someone());
		await writeFile(join(dir, "a.txt"), "hello");
		await refused(files.makeFolder({ path: join(dir, "a.txt", "b") }, context), "invalid");
		await refused(files.makeFolder({ path: join(dir, "a.txt") }, context), "invalid");
	});

	it("is told before it is made: the names below the nearest folder there that aren't, through links", async () => {
		const { files } = await filesOf(await someone());
		await mkdir(join(dir, "src"));
		await symlink(join(dir, "src"), join(dir, "linked"));
		const missing = (path: string) => files.nearestFolder({ path }, context);
		assert.deepEqual(await missing(`${dir}/linked/a/b/`), { missing: ["a", "b"] });
		assert.deepEqual(await missing(join(dir, "src")), { missing: [] });
		assert.deepEqual(await missing(`${dir}/new/..`), { missing: [] }, "`..` taken away first");
	});

	it("tells nothing where no folder could be made: a file on the way, a link leading nowhere", async () => {
		const { files } = await filesOf(await someone());
		await writeFile(join(dir, "a.txt"), "hello");
		await symlink(join(dir, "gone"), join(dir, "dangling"));
		await refused(files.nearestFolder({ path: join(dir, "a.txt", "b") }, context), "invalid");
		await refused(files.nearestFolder({ path: join(dir, "a.txt") }, context), "invalid", "notFolder");
		await refused(files.nearestFolder({ path: join(dir, "dangling", "child") }, context), "invalid");
	});

	it("is refused for a path another system spells: it would read as a relative name", async () => {
		const { files } = await filesOf(await someone());
		const other = process.platform === "win32" ? "/srv/new" : "C:\\new";
		await refused(files.makeFolder({ path: other }, context), "invalid", "notFullPath");
		await refused(files.nearestFolder({ path: other }, context), "invalid", "notFullPath");
	});
});

describe("one file, one chip key", () => {
	it("through a link: `./linked` offers the folder it leads to, as `./linked/`'s Mention this folder; a file link too", async () => {
		// Astra A, round 1: a leaf link's chip kept the link's path, a key of its own beside its folder's.
		const { files } = await filesOf(await someone());
		await mkdir(join(dir, "real"));
		await writeFile(join(dir, "a.txt"), "");
		await symlink(join(dir, "real"), join(dir, "linked"));
		await symlink(join(dir, "a.txt"), join(dir, "file-link"));
		const search = fileSearch(
			files,
			device,
			{ kind: "base", working: dir },
			await realpath(server.home),
			"Mention this folder",
		);
		const leaf = (await search("./linked", context)).find(({ label }) => label === "linked/");
		const inside = (await search("./linked/", context)).find(({ hint }) => hint === "Mention this folder");
		assert.deepEqual(
			[leaf?.subject.path, leaf?.continueWith],
			[join(dir, "real"), "./linked/"],
			"a link's chip is what it leads to",
		);
		assert.ok(leaf?.key, "the folder link has a key");
		assert.equal(leaf.key, inside?.key);
		const file = (await search("./file-li", context)).find(({ label }) => label === "file-link");
		assert.equal(file?.subject.path, join(dir, "a.txt"));
		assert.ok(file?.key, "the file link has a key");
		assert.equal(file.key, (await search("./a.t", context)).find(({ label }) => label === "a.txt")?.key);
	});
});

describe("a folder's listing", () => {
	it("is folders first, then by name; only the folders for a folder picker", async () => {
		await mkdir(join(dir, "b"));
		await mkdir(join(dir, "Z"));
		await writeFile(join(dir, "a.txt"), "");
		await writeFile(join(dir, "C.txt"), "");
		await symlink(join(dir, "b"), join(dir, "link"));
		const ann = await someone();
		const { status, rows, moreAfter } = await listed(await listingOf(ann, dir));
		assert.deepEqual(status, { kind: "read", count: 5 });
		assert.deepEqual(names(rows), ["Z", "b", "C.txt", "a.txt", "link"], "the folders first, each by name");
		assert.deepEqual(
			rows.map((entry) => entry.kind),
			["directory", "directory", "file", "file", "symlink"],
		);
		assert.equal(moreAfter, false);
		const folders = await listed(await listingOf(ann, dir, { folders: true, hidden: false }));
		assert.deepEqual(names(folders.rows), ["Z", "b"], "only the folders");
	});

	it("leaves hidden entries out but a project's own dotfiles, and holds every one with hidden", async () => {
		await mkdir(join(dir, ".git"));
		await mkdir(join(dir, ".github"));
		await mkdir(join(dir, "src"));
		for (const name of [".DS_Store", ".env.local", ".gitignore", ".zsh_history", "Thumbs.db", "a.txt"])
			await writeFile(join(dir, name), "");
		const ann = await someone();
		const shown = await listed(await listingOf(ann, dir));
		assert.deepEqual(
			names(shown.rows),
			[".github", "src", ".env.local", ".gitignore", "a.txt"],
			"hidden entries left out",
		);
		assert.deepEqual(shown.status, { kind: "read", count: 5 });
		const all = await listed(await listingOf(ann, dir, { folders: false, hidden: true }));
		assert.deepEqual(names(all.rows), [
			".git",
			".github",
			"src",
			".DS_Store",
			".env.local",
			".gitignore",
			".zsh_history",
			"Thumbs.db",
			"a.txt",
		]);
		const folders = await listed(await listingOf(ann, dir, { folders: true, hidden: false }));
		assert.deepEqual(names(folders.rows), [".github", "src"], "a picker's folders, hidden ones left out");
	});

	// Page audit round 2 (M1): each More read and sorted the whole folder again, 10,000 entries at 200 a page reading
	// 500,000; a file made a folder between pages showed twice.
	it("shows a page first and More the rest, reading the folder no more", async () => {
		await mkdir(join(dir, "zz"));
		const made = Array.from({ length: FILES_PAGE + 10 }, (_, i) => `f${String(i).padStart(4, "0")}`);
		for (const name of made) await writeFile(join(dir, name), "");
		const listing = await listingOf(await someone(), dir);
		// Followed for the whole case, as a screen follows it: the list's window and the folder's read are kept.
		const following = await listing.entries.watch(context);
		following.start(async () => {});
		const first = await listed(listing);
		assert.equal(first.rows.length, FILES_PAGE);
		assert.equal(first.rows[0]!.name, "zz", "the folder first");
		assert.equal(first.moreAfter, true);
		// Made on the machine after the read: only a new read shows it, and More reads nothing.
		await writeFile(join(dir, "f9999"), "");
		await listing.more({}, context);
		const all = await until(
			listing.entries,
			(value) => value?.rows.length === made.length + 1,
			within("the rest", context),
		);
		assert.deepEqual(names(all.rows), ["zz", ...made], "the rest after the first page, the read's rows only");
		await listing.refresh({}, context);
		await until(
			listing.entries,
			(value) => value?.rows.at(-1)?.name === "f9999",
			within("a refresh reads the folder again", context),
		);
		await following.stop();
	});

	// Page audit round 2 (M1): a failed read was a refused page that dropped every row shown, and nothing said a failed
	// read from an empty folder apart on a list.
	it("says a failed read as its status, never an empty folder, and reads again at a refresh", async () => {
		await writeFile(join(dir, "a.txt"), "");
		const ann = await someone();
		const onFile = await listed(await listingOf(ann, join(dir, "a.txt")));
		assert.equal(onFile.status.kind, "failed");
		assert.equal(onFile.status.kind === "failed" ? onFile.status.message?.key : undefined, "notFolder");
		assert.deepEqual(onFile.rows, []);
		const gone = join(dir, "later");
		const listing = await listingOf(ann, gone);
		assert.equal((await listed(listing)).status.kind, "failed", "no such folder yet");
		await mkdir(gone);
		await writeFile(join(gone, "b.txt"), "");
		await listing.refresh({}, context);
		const again = await listed(listing);
		assert.deepEqual(again.status, { kind: "read", count: 1 });
		assert.deepEqual(names(again.rows), ["b.txt"]);
	});
});

describe("a shown path", () => {
	it("follows what it names, links resolved; a path not there is its failure until a refresh finds it", async () => {
		await writeFile(join(dir, "a.txt"), "hello");
		await symlink(join(dir, "a.txt"), join(dir, "link"));
		const client = await server.client(await someone(), context);
		const shown = await client.get(FileShown, { workspace: pi, machine: device, path: join(dir, "link") }, context);
		const found = await until(shown.entry, (value) => value !== undefined, within("the entry", context));
		assert.equal(found.kind === "found" ? found.entry.path : undefined, join(dir, "a.txt"), "the link resolved");
		const later = await client.get(FileShown, { workspace: pi, machine: device, path: join(dir, "b.txt") }, context);
		const missing = await until(later.entry, (value) => value !== undefined, within("the failure", context));
		assert.equal(missing.kind === "failed" ? missing.message?.key : undefined, "notFound");
		await writeFile(join(dir, "b.txt"), "hi");
		await later.refresh({}, context);
		await until(later.entry, (value) => value?.kind === "found", within("found after a refresh", context));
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

	it("types a file by the type its name says, a name none says as bytes, each an attachment", async () => {
		await writeFile(join(dir, "beep.wav"), "RIFF");
		await writeFile(join(dir, "a.txt"), "hello");
		await writeFile(join(dir, "x.svg"), "<svg/>");
		await writeFile(join(dir, "blob.unknownext"), "?");
		const auth = { authorization: `Bearer ${server.token(await someone())}` };
		const sound = await get(route(join(dir, "beep.wav")), auth);
		assert.equal(sound.headers.get("content-type"), "audio/wav");
		assert.match(sound.headers.get("content-disposition") ?? "", /^attachment;/, "a navigation saves it");
		assert.equal((await get(route(join(dir, "a.txt")), auth)).headers.get("content-type"), "text/plain");
		const drawing = await get(route(join(dir, "x.svg")), auth);
		assert.equal(drawing.headers.get("content-type"), "image/svg+xml");
		assert.match(
			drawing.headers.get("content-disposition") ?? "",
			/^attachment;/,
			"saved, never shown on Pi's origin",
		);
		assert.equal(drawing.headers.get("x-content-type-options"), "nosniff");
		const other = await get(route(join(dir, "blob.unknownext")), auth);
		assert.equal(other.headers.get("content-type"), "application/octet-stream");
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

	it("is signed in for every request by an address asked to last an hour", async () => {
		await writeFile(join(dir, "a.txt"), "0123456789");
		const ann = await signedIn(await someone());
		const { url } = await as(ann, (files, ctx) => files.download({ path: join(dir, "a.txt"), lasts: "hour" }, ctx));
		const first = await get(url, { range: "bytes=0-3" });
		assert.equal(first.status, 206);
		assert.equal(await first.text(), "0123");
		const seek = await get(url, { range: "bytes=6-" });
		assert.equal(seek.status, 206, "a seek is signed in by the same address");
		assert.equal(await seek.text(), "6789");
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

describe("the page route", () => {
	it("shows an HTML file inline, sandboxed under a CSP of its own, framed only by the page's origin", async () => {
		await writeFile(join(dir, "page.html"), "<p>hi</p>");
		const ann = await signedIn(await someone());
		const { url } = await as(ann, (files, ctx) => files.page({ path: join(dir, "page.html") }, ctx));
		assert.match(url, /^\/x\/pi\.files\/page\//);
		const shown = await get(url);
		assert.equal(shown.status, 200);
		assert.equal(await shown.text(), "<p>hi</p>");
		assert.equal(shown.headers.get("content-type"), "text/html");
		assert.match(shown.headers.get("content-disposition") ?? "", /^inline;/, "shown inline, which Chord sandboxes");
		const csp = shown.headers.get("content-security-policy") ?? "";
		assert.match(csp, /(^|; )default-src 'none'(;|$)/);
		assert.match(csp, /(^|; )style-src 'unsafe-inline'(;|$)/);
		assert.match(csp, /(^|; )frame-ancestors 'self'(;|$)/);
		assert.match(csp, /; sandbox$/, "no scripts, forms or popups; an origin of its own");
		assert.doesNotMatch(csp, /script-src/, "no script source");
		assert.equal(shown.headers.get("x-frame-options"), "SAMEORIGIN");
		assert.equal(shown.headers.get("x-content-type-options"), "nosniff");
		assert.equal((await get(url)).status, 200, "a frame loads it again when it moves");
	});

	it("names a relay's shell in frame-ancestors, since every ancestor is checked; no X-Frame-Options then", async () => {
		await writeFile(join(dir, "page.html"), "<p>hi</p>");
		const ann = await signedIn(await someone());
		const { url } = await as(ann, (files, ctx) => files.page({ path: join(dir, "page.html") }, ctx));
		const relayed = await get(url, { "x-forwarded-for": "203.0.113.9", [RELAY_HEADER]: SECRET });
		assert.equal(relayed.status, 200);
		const csp = relayed.headers.get("content-security-policy") ?? "";
		assert.match(csp, new RegExp(`(^|; )frame-ancestors 'self' ${SHELL}(;|$)`));
		assert.equal(relayed.headers.get("x-frame-options"), null, "frame-ancestors alone speaks");
	});

	it("is refused for a file that isn't HTML, by `page` and by the route", async () => {
		await writeFile(join(dir, "a.txt"), "hello");
		const ann = await signedIn(await someone());
		await assert.rejects(
			as(ann, (files, ctx) => files.page({ path: join(dir, "a.txt") }, ctx)),
			(error) => isChordError(error) && error.code === "invalid",
			"`page` shows only HTML",
		);
		const auth = { authorization: `Bearer ${server.token(await someone())}` };
		assert.equal(
			(await get(pagePath(pi, device, join(dir, "a.txt")), auth)).status,
			404,
			"the page route shows only HTML",
		);
	});
});

/**
 * A session at `folder` on This device, made below Pi as server code, and a person let in on it alone as a Participant
 * there: Read on This device in the session, no Use.
 */
async function participantOf(folder: string): Promise<{ readonly session: WorkspaceId; readonly ben: Person }> {
	const session = await server.host.root(async (ctx) => {
		const things = await thingsStore(server.host, ctx);
		const location = { machine: device, folder };
		const input = { location: { kind: "folder", location } };
		return things.makeWorkspace({ kind: SessionWorkspace.name, workspace: pi, name: "Robot", input, by: BY }, ctx);
	}, context);
	const ben = await person(server, { name: "Ben", in: [session], role: "participant" }, context);
	return { session, ben };
}

/** `who`'s `Files` on This device in `workspace`, on a client of their own. */
async function filesIn(who: PiRoamPrincipal, workspace: WorkspaceId): Promise<Reference<typeof Files>> {
	const client = await server.client(who, context);
	return client.get(Files, { workspace, machine: device }, context);
}

describe("a session's participant", () => {
	/** A folder outside the session's, of the case's own. */
	let outside: string;

	beforeEach(async () => {
		outside = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-files-out-")));
		await writeFile(join(outside, "secret.txt"), "secret");
	});

	afterEach(async () => {
		await rm(outside, { recursive: true, force: true });
	});

	it("reaches the session's folder: its access, a member, a listing and the route", async () => {
		await writeFile(join(dir, "a.txt"), "hello");
		const { session, ben } = await participantOf(dir);
		const files = await filesIn(ben, session);
		const access = await until(files.access, (value) => value !== undefined, within("the access", context));
		assert.ok(access?.kind === "read" && access.folders.includes(dir), "the session's folder among the access's");
		assert.equal((await files.read({ path: join(dir, "a.txt") }, context)).kind, "text");
		const client = await server.client(ben, context);
		const listing = await client.get(
			FolderListing,
			{ workspace: session, machine: device, path: dir, ...PANE, screen: "s1" },
			context,
		);
		assert.deepEqual(names((await listed(listing)).rows), ["a.txt"]);
		const response = await get(downloadPath(session, device, join(dir, "a.txt")), {
			authorization: `Bearer ${server.token(ben)}`,
		});
		assert.equal(response.status, 200);
		assert.equal(await response.text(), "hello");
	});

	it("is refused outside: a member, a listing, a shown path and the route", async () => {
		const { session, ben } = await participantOf(dir);
		const files = await filesIn(ben, session);
		await assert.rejects(
			files.read({ path: join(outside, "secret.txt") }, context),
			refusal("forbidden", "outsideFolders"),
			"a member is refused outside the session's folder",
		);
		await assert.rejects(
			files.search({ folder: outside, query: "secret" }, context),
			refusal("forbidden", "outsideFolders"),
		);
		const client = await server.client(ben, context);
		const listing = await client.get(
			FolderListing,
			{ workspace: session, machine: device, path: outside, ...PANE, screen: "s1" },
			context,
		);
		const { status, rows } = await listed(listing);
		assert.equal(status.kind === "failed" ? status.message?.key : status.kind, "outsideFolders");
		assert.deepEqual(rows, [], "nothing listed outside");
		const shown = await client.get(
			FileShown,
			{ workspace: session, machine: device, path: join(outside, "secret.txt") },
			context,
		);
		const entry = await until(shown.entry, (value) => value !== undefined, within("the shown path", context));
		assert.equal(entry.kind === "failed" ? entry.message?.key : entry.kind, "outsideFolders");
		const response = await get(downloadPath(session, device, join(outside, "secret.txt")), {
			authorization: `Bearer ${server.token(ben)}`,
		});
		assert.equal(response.status, 403);
		// A path that names nothing outside is refused the same: a refusal never tells what exists there.
		await assert.rejects(
			files.info({ path: join(outside, "none.txt") }, context),
			refusal("forbidden", "outsideFolders"),
		);
	});

	it("is refused through a link inside that leads out", async () => {
		await symlink(outside, join(dir, "out"));
		const { session, ben } = await participantOf(dir);
		const files = await filesIn(ben, session);
		await assert.rejects(
			files.read({ path: join(dir, "out", "secret.txt") }, context),
			refusal("forbidden", "outsideFolders"),
		);
		const client = await server.client(ben, context);
		const listing = await client.get(
			FolderListing,
			{ workspace: session, machine: device, path: join(dir, "out"), ...PANE, screen: "s1" },
			context,
		);
		const { status, rows } = await listed(listing);
		assert.equal(status.kind === "failed" ? status.message?.key : status.kind, "outsideFolders");
		assert.deepEqual(rows, [], "nothing listed through the link");
		const shown = await client.get(
			FileShown,
			{ workspace: session, machine: device, path: join(dir, "out", "secret.txt") },
			context,
		);
		const entry = await until(shown.entry, (value) => value !== undefined, within("the shown path", context));
		assert.equal(entry.kind === "failed" ? entry.message?.key : entry.kind, "outsideFolders");
	});

	it("Read lands only at the address attach answered: never with a bearer, nor into the folder", async () => {
		const { session, ben } = await participantOf(dir);
		const files = await filesIn(ben, session);
		await assert.rejects(files.upload({ folder: dir, name: "b.txt" }, context), refusal("forbidden", "viewOnly"));
		const bearer = (path: string) =>
			fetch(`http://127.0.0.1:${server.port}${path}`, {
				method: "PUT",
				body: "hi",
				headers: { authorization: `Bearer ${server.token(ben)}` },
			});
		assert.equal((await bearer(uploadPath(session, device, join(dir, "b.txt")))).status, 403, "not into the folder");
		const { url, path } = await attached(await signedIn(ben), session, "note.txt");
		assert.equal((await bearer(uploadPath(session, device, path))).status, 403, "a bearer to its path is refused");
		assert.equal((await addressed(url, "hi")).status, 200, "attach's address lands");
		assert.deepEqual(await files.read({ path }, context), { kind: "text", text: "hi", size: 2 });
	});

	it("Read lands an attachment, never over an existing file", async () => {
		const { session, ben } = await participantOf(dir);
		const files = await filesIn(ben, session);
		const { url, path } = await attached(await signedIn(ben), session, "note.txt");
		assert.equal((await addressed(url, "mine")).status, 200, "the attachment lands");
		assert.notEqual((await addressed(url, "over")).status, 200, "never over it");
		assert.deepEqual(await files.read({ path }, context), { kind: "text", text: "mine", size: 4 });
	});

	it("Read lands two attachments of one name as two files", async () => {
		const { session, ben } = await participantOf(dir);
		const files = await filesIn(ben, session);
		const signed = await signedIn(ben);
		const first = await attached(signed, session, "note.txt");
		const second = await attached(signed, session, "note.txt");
		assert.notEqual(first.path, second.path, "two names");
		const landed = await Promise.all([addressed(first.url, "one"), addressed(second.url, "two")]);
		assert.deepEqual(
			landed.map((response) => response.status),
			[200, 200],
		);
		assert.deepEqual(await files.read({ path: first.path }, context), { kind: "text", text: "one", size: 3 });
		assert.deepEqual(await files.read({ path: second.path }, context), { kind: "text", text: "two", size: 3 });
	});

	it("is refused through a link inside to a file outside that isn't there, as to one that is", async () => {
		await symlink(join(outside, "secret.txt"), join(dir, "there"));
		await symlink(join(outside, "none.txt"), join(dir, "gone"));
		const { session, ben } = await participantOf(dir);
		const files = await filesIn(ben, session);
		for (const name of ["there", "gone"]) {
			await assert.rejects(
				files.info({ path: join(dir, name) }, context),
				refusal("forbidden", "outsideFolders"),
				`${name}: refused as outside`,
			);
		}
		// A file missing inside is the machine's not-found.
		await assert.rejects(files.info({ path: join(dir, "missing.txt") }, context), refusal("invalid", "notFound"));
	});

	it("loses a listing of the folder the session moved away from", async () => {
		const next = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-files-next-")));
		try {
			const { session, ben } = await participantOf(dir);
			const client = await server.client(ben, context);
			const listing = await client.get(
				FolderListing,
				{ workspace: session, machine: device, path: dir, ...PANE, screen: "s1" },
				context,
			);
			// Followed for the whole case, as an open pane follows its rows.
			const rows = await listing.entries.watch(context);
			rows.start(async () => {});
			await listed(listing);
			await server.host.root(
				async (ctx) => {
					// A session's workspace id is its session's.
					const thing = await agentThingOf(server.host, session as SessionId, ctx);
					const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
					await agent.moveLocation!({ location: { machine: device, folder: next } }, ctx);
				},
				context,
				{ principal: await owner(server, context) },
			);
			const left = await until(
				listing.status,
				(value) => value?.kind === "failed",
				within("the listing outside", context),
			);
			assert.equal(left?.kind === "failed" ? left.message?.key : left?.kind, "outsideFolders");
			assert.deepEqual(listing.entries.value?.rows, [], "nothing listed of the folder left");
			await rows.stop();
			const files = await filesIn(ben, session);
			const access = await until(
				files.access,
				(value) => value?.kind === "read" && value.folders.includes(next),
				within("the access", context),
			);
			assert.ok(access?.kind === "read" && !access.folders.includes(dir), "the folder moved to, not the one left");
		} finally {
			await rm(next, { recursive: true, force: true });
		}
	});
});

/** A PUT of `body` to `url` (an address `attach` answered: signed in by itself), no other credential. */
function addressed(url: string, body: string): Promise<Response> {
	return fetch(`http://127.0.0.1:${server.port}${url}`, { method: "PUT", body });
}

/**
 * `Files.attach`'s answer for `name` at `workspace`, called as `who`'s real sign-in (the address it answers signs in as
 * the calling one).
 */
function attached(who: Person, workspace: WorkspaceId, name: string): Promise<{ url: string; path: string }> {
	return server.host.root(
		async (ctx) => (await ctx.get(Files, { workspace, machine: device })).attach({ name }, ctx),
		context,
		{ principal: who },
	);
}
