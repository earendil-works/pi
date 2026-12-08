// A machine's folders (`folders.ts`, `Folders { workspace, machine }`, target §7): a page lists the folders of the
// folder a path names, resolved against the machine's home (`~`, `~/…`, a relative path) to its canonical full path,
// with its parent (none at `/`) and the machine's home; folders only (a link to one listed under its own name, a file
// or a broken link not), the machine's hidden folders left out and refused, by folded name (case and accents aside,
// the name breaking ties), at most `FOLDERS_PAGE` a page, `next` the name the next page starts after; a path that
// names nothing, no folder, or a folder the machine's account may not read is told as such. The object is for a person
// with Use and an agent with Work there, live (a revoked Use denies it), never the server or anyone else; holding it
// reaches the machine before any listing; a reload of the plugin keeps it.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	FOLDERS_PAGE,
	type FolderPage,
	Folders,
	type MachineId,
	MachineV1,
	type P4Principal,
	type PluginFacet,
	type Reference,
	ThisDevice,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { FileError, OneThing, ServerRuntime } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { BY, type KindServer, kindServer, refusalKey, refused } from "../../things/test/kind-server.ts";
import environmentsServer from "../server.ts";
import { BOX_HOME, BoxConnects, connectedBoxes, TestBox } from "./test-machine.ts";

/** The environments plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

let n: KindServer<typeof ThisDevice>;
let boxes: BoxConnects;
/** The test's own folder: This device's home and Pi's data directory inside. */
let own: string;
let home: string;
let dataDir: string;
let device: MachineId;

/** The base's runtime as the environments plugin reads it: This device's home and Pi's data directory (hidden). */
function runtime(): PluginFacet<P4Principal> {
	return {
		name: "p4.server",
		facet: defineFacet((host) =>
			host.serve(ServerRuntime, {
				compose: () => ({ machine: { user: "ann", hostname: "test" }, home, dataDir }) as unknown as ServerRuntime,
			}),
		),
	};
}

beforeEach(async () => {
	own = await realpath(await mkdtemp(join(tmpdir(), "p4-folders-")));
	home = join(own, "home");
	dataDir = join(home, ".p4-data");
	await mkdir(dataDir, { recursive: true });
	boxes = new BoxConnects();
	n = await kindServer({ name: "p4.environments", root: ROOT, server: environmentsServer }, ThisDevice, context, [
		runtime(),
		connectedBoxes(boxes),
	]);
	const one = await n.host.get(OneThing, { kind: ThisDevice.name }, context);
	device = ids.thing(await until(one.thing, (thing) => thing !== "", within("This device", context)), MachineV1);
	one.release();
});

afterEach(async () => {
	try {
		await n.close();
	} finally {
		// The unreadable folder a case made can't be removed until it is readable again.
		await chmod(join(home, "locked"), 0o700).catch(() => {});
		await rm(own, { recursive: true, force: true });
	}
});

/** Runs `fn` with `principal` holding `Folders { workspace, machine }`. */
function browsing<T>(
	principal: P4Principal,
	workspace: WorkspaceId,
	machine: MachineId,
	fn: (folders: Reference<typeof Folders>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return n.host.root(async (ctx) => fn(await ctx.get(Folders, { workspace, machine }), ctx), context, { principal });
}

/** Lists `path` (after `after`) on This device in Pi as Leo, an Editor there. */
async function list(path: string, after?: string): Promise<FolderPage> {
	const leo = await n.person("Leo");
	return browsing(leo, n.pi, device, (folders, ctx) =>
		folders.list({ path, ...(after === undefined ? {} : { after }) }, ctx),
	);
}

/** The home's tree: folders of several cases and accents, a dot folder, a file, links, an unreadable folder. */
async function seed(): Promise<void> {
	for (const name of ["b", "A", "ä", ".config", "locked", "many"]) await mkdir(join(home, name));
	await writeFile(join(home, "c.txt"), "a file");
	await symlink(join(home, "b"), join(home, "link-to-b"));
	await symlink(join(home, "nowhere"), join(home, "broken"));
	await symlink(join(home, "c.txt"), join(home, "link-to-file"));
	await symlink(dataDir, join(home, "link-to-data"));
	await chmod(join(home, "locked"), 0o000);
}

describe("a page", () => {
	it("lists the home's folders for `~`: folders and links to one, by folded name, the hidden data left out", async () => {
		await seed();
		const page = await list("~");
		assert.deepEqual(
			page,
			{
				kind: "listed",
				path: home,
				parent: own,
				home,
				folders: [".config", "A", "ä", "b", "link-to-b", "locked", "many"],
				next: null,
			},
			"the home's folders by folded name, links to one included, files and the hidden data left out",
		);
	});

	it("resolves `~/…`, a relative path (below the home) and a full one to the canonical folder", async () => {
		await seed();
		for (const path of ["~/b", "b", join(home, "b"), join(home, "many", "..", "b"), join(home, "link-to-b")]) {
			const page = await list(path);
			assert.equal(page.kind === "listed" ? page.path : page, join(home, "b"), `${path}: resolved to the folder`);
		}
		const root = await list("/");
		assert.deepEqual(root.kind === "listed" ? root.parent : root, null, "`/` has no parent");
	});

	it("tells a missing path, a file, an unreadable folder and the hidden data apart", async () => {
		await seed();
		assert.deepEqual(await list("~/nowhere"), { kind: "failed", path: join(home, "nowhere"), reason: "missing" });
		assert.deepEqual(await list("~/c.txt"), { kind: "failed", path: join(home, "c.txt"), reason: "notFolder" });
		assert.deepEqual(await list("~/locked"), { kind: "failed", path: join(home, "locked"), reason: "denied" });
		assert.deepEqual(await list(dataDir), { kind: "failed", path: dataDir, reason: "hidden" }, "the data hidden");
		assert.deepEqual(await list("~/link-to-data"), { kind: "failed", path: dataDir, reason: "hidden" });
	});

	// Astra, round 1: a page goes on strictly after its start, whatever changed in the folder between the two.
	it("goes on after the cursor when the folder changed between pages", async () => {
		for (let i = 0; i <= FOLDERS_PAGE; i++) await mkdir(join(home, `a${String(i).padStart(3, "0")}`));
		const first = await list("~");
		assert.ok(first.kind === "listed" && first.next === "a199");
		await rm(join(home, "a199"), { recursive: true });
		await mkdir(join(home, "a199a"));
		await mkdir(join(home, "a000a"));
		const second = await list("~", "a199");
		assert.deepEqual(second.kind === "listed" ? [second.folders, second.next] : second, [["a199a", "a200"], null]);
	});

	it("pages by name: at most a page each, `next` where the next goes on, every folder once", async () => {
		const total = FOLDERS_PAGE * 2 + 50;
		const names = Array.from({ length: total }, (_, i) => `d${String(i).padStart(4, "0")}`);
		await mkdir(join(home, "many"));
		// Made in reverse, so the directory's own order is no help.
		for (const name of names.toReversed()) await mkdir(join(home, "many", name));
		await writeFile(join(home, "many", "a-file"), "");
		const seen: string[] = [];
		let after: string | undefined;
		let pages = 0;
		for (;;) {
			const page = await list("~/many", after);
			assert.ok(page.kind === "listed");
			assert.ok(page.folders.length <= FOLDERS_PAGE);
			seen.push(...page.folders);
			pages++;
			assert.ok(pages <= 3, "every folder once, a page at a time");
			if (page.next === null) break;
			assert.equal(page.next, page.folders.at(-1));
			after = page.next;
		}
		assert.deepEqual([seen, pages], [names, 3], "every folder once, a page at a time");
	});
});

describe("a link's target", () => {
	/** The box made in Pi, held as Leo, its stand-in host's files replaced by `files` once it connected. */
	async function onBox(
		files: object,
		fn: (folders: Reference<typeof Folders>, ctx: Ctx<P4Principal>) => Promise<void>,
	) {
		const box = ids.thing(
			await n.things.make({ kind: TestBox.name, name: "Box", workspace: n.pi, input: {}, by: BY }, context),
			MachineV1,
		);
		const leo = await n.person("Leo");
		await browsing(leo, n.pi, box, async (folders, ctx) => {
			const made = await eventually(
				() => boxes.made[0],
				(connection) => connection !== undefined,
			);
			Object.assign(made!.host.env, files);
			await fn(folders, ctx);
		});
	}

	/** A directory reader answering `entries` in one page. */
	const reader = (entries: readonly object[]) => async () => ({
		ok: true,
		value: { next: async () => ({ ok: true, value: { done: true, entries } }), close: async () => {} },
	});

	// Astra, round 1: a failure reading a link's target answered a page as if the link were none.
	it("fails the page when it can't be read for a reason other than its being gone or unreadable", async () => {
		const link = { name: "docs-link", path: `${BOX_HOME}/docs-link`, kind: "symlink" };
		await onBox(
			{
				canonicalPath: async (path: string) =>
					path === link.path
						? { ok: false, error: new FileError("unknown", "volume I/O failed", path) }
						: { ok: true, value: path },
				fileInfo: async (path: string) => ({
					ok: true,
					value: { name: "", path, kind: "directory", size: 0, mtimeMs: 0 },
				}),
				openDirReader: reader([link]),
			},
			async (folders, ctx) => {
				const listed = await folders.list({ path: "~" }, ctx).then(
					() => "listed",
					(error: unknown) => String(error),
				);
				assert.match(listed, /volume I\/O failed/, "a failed link read fails the page");
			},
		);
	});

	// Astra, round 1: links past a full page were read though they could never be on it.
	it("is never read for a link whose name falls past a full page", async () => {
		let reads = 0;
		const entries = Array.from({ length: FOLDERS_PAGE + 1 + 100 }, (_, i) => {
			const name = `d${String(i).padStart(4, "0")}`;
			return { name, path: `${BOX_HOME}/${name}`, kind: i <= FOLDERS_PAGE ? "directory" : "symlink" };
		});
		await onBox(
			{
				canonicalPath: async (path: string) => {
					if (path !== BOX_HOME) reads++;
					return { ok: true, value: path };
				},
				fileInfo: async (path: string) => {
					if (path !== BOX_HOME) reads++;
					return { ok: true, value: { name: "", path, kind: "directory", size: 0, mtimeMs: 0 } };
				},
				openDirReader: reader(entries),
			},
			async (folders, ctx) => {
				const page = await folders.list({ path: "~" }, ctx);
				assert.equal(page.kind === "listed" ? page.next : page.kind, "d0199");
				assert.equal(reads, 0, "no link past the page read");
			},
		);
	});
});

describe("who may hold it", () => {
	it("a person with Use and an agent with Work there; a person without Use, anyone elsewhere and the server not", async () => {
		const family = await n.workspace(ids.session("s1"));
		const leo = await n.person("Leo", family);
		const kim = await n.person("Kim", family);
		const agent: P4Principal = { kind: "worker", session: ids.session("s1") };
		const outsider = await n.person("Ola", await n.workspace(ids.session("s2")));
		// A Viewer sees the machine (Read) but may not use it (Use is Participant's).
		await n.role(family, family, { kind: "person", person: kim.person }, "viewer");
		const listed = (principal: P4Principal) =>
			browsing(principal, family, device, async (folders, ctx) => (await folders.list({ path: "~" }, ctx)).kind);
		assert.equal(await listed(leo), "listed");
		assert.equal(await listed(agent), "listed");
		const refusal = (principal: P4Principal) => listed(principal).then(() => "listed", refusalKey);
		assert.equal(await refusal(kim), "notHere", "a Viewer may not browse the machine");
		assert.equal(await refusal(outsider), "notHere", "nobody from elsewhere");
		assert.equal(await refusal({ kind: "server" }), "notHere", "never the server");
	});

	it("loses a person whose Use is taken while held", async () => {
		const leo = await n.person("Leo");
		await browsing(leo, n.pi, device, async (folders, ctx) => {
			await n.role(n.pi, device, { kind: "person", person: leo.person }, "none");
			await until(folders.state, (state) => state.kind === "failed", within("denied", ctx));
		});
	});

	it("refuses a thing that is no machine, or only an inherited property of the answers", async () => {
		const leo = await n.person("Leo");
		await refused(
			browsing(leo, n.pi, ids.thing("toString", MachineV1), async () => undefined),
			"forbidden",
			"notHere",
		);
	});
});

describe("the machine's connection", () => {
	it("is reached as the object is held, before any listing, and kept for it", async () => {
		const box = ids.thing(
			await n.things.make({ kind: TestBox.name, name: "Box", workspace: n.pi, input: {}, by: BY }, context),
			MachineV1,
		);
		const leo = await n.person("Leo");
		await browsing(leo, n.pi, box, async () => {
			await eventually(
				() => boxes.connects,
				(connects) => connects === 1,
			);
		});
	});

	it("a reload of the plugin keeps a held object: it lists again", async () => {
		await seed();
		const leo = await n.person("Leo");
		await browsing(leo, n.pi, device, async (folders, ctx) => {
			await n.reload();
			await until(folders.state, (state) => state.kind === "live", within("bound again", ctx));
			assert.equal((await folders.list({ path: "~" }, ctx)).kind, "listed");
		});
		assert.deepEqual(n.world.errors, []);
	});
});
