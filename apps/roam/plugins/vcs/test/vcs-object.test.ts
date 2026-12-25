// `Vcs { session }` (`vcs-object.ts`) on Pi Roam's real server, with the git backend, over a repository in a session's
// folder on This device. Pins: admission is presence in the session (an outsider is denied); the stack, files and a
// patch come from the backend for the session's location; a person's comment is a draft, an agent's open, its lines
// read from the file on disk and its range all changes when it names none; a reply joins its thread's start; only a
// comment's author edits or removes it; resolving resolves the whole thread but a person's drafts; `send` with no drafts
// is refused; an archived session keeps its comments, one deleted for good takes them along; a session's participant
// (Read alone on the machine there) reads and comments on the session's repository and is refused another one elsewhere
// on the machine.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	person,
	refused,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { BY, type Person } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { type Comment, Vcs } from "../contract.ts";
import { CommentsStore } from "../store.ts";

/** A server with a session working in a git repository of the case's own on This device. */
type World = {
	readonly server: TestServer;
	readonly project: WorkspaceId;
	readonly session: SessionId;
	readonly device: MachineId;
	readonly dir: string;
	readonly owner: Person;
};

let w: World;

beforeEach(async () => {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-vcs-")));
	repository(dir);
	const server = await testServer({}, context);
	const made = await server.host.root(async (ctx) => {
		const things = await thingsStore(server.host, ctx);
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing implements the machine interface.
		const device = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
		const make = (kind: string, workspace: WorkspaceId, name: string, input: object) =>
			things.makeWorkspace({ kind: kind as typeof Project.name, workspace, name, input, by: BY }, ctx);
		const project = await make(Project.name, things.pi, "shop", { folder: dir });
		const location = { machine: device, folder: dir };
		const session = sessionOf(
			await make(SessionWorkspace.name, project, "Review", { location: { kind: "folder", location } }),
		);
		return { project, session, device };
	}, context);
	w = { server, ...made, dir, owner: await owner(server, context) };
});

afterEach(async () => {
	try {
		assert.deepEqual(w.server.errors, []);
		await w.server.close(context);
	} finally {
		await rm(w.dir, { recursive: true, force: true });
	}
});

/** A repository at `dir`: `main` with one commit, branch `topic` with one more, and an uncommitted change. */
function repository(dir: string): void {
	const git = (...args: string[]) =>
		execFileSync("git", args, {
			cwd: dir,
			env: {
				...process.env,
				GIT_AUTHOR_NAME: "Ann",
				GIT_AUTHOR_EMAIL: "ann@example.com",
				GIT_COMMITTER_NAME: "Ann",
				GIT_COMMITTER_EMAIL: "ann@example.com",
				GIT_CONFIG_NOSYSTEM: "1",
			},
		});
	git("init", "-q", "-b", "main");
	execFileSync("sh", ["-c", "printf 'one\\ntwo\\n' > a.txt"], { cwd: dir });
	git("add", "-A");
	git("commit", "-qm", "Base");
	git("switch", "-qc", "topic");
	execFileSync("sh", ["-c", "printf 'one\\n2\\nthree\\n' > a.txt"], { cwd: dir });
	git("commit", "-qam", "Change");
	execFileSync("sh", ["-c", "printf 'one\\n2\\nthree\\nfour\\n' > a.txt"], { cwd: dir });
}

/** Where the session works, as a request names it. */
function here() {
	return { machine: w.device, folder: w.dir as FolderPath };
}

/** Runs `fn` with `Vcs` of the session held as `who`. */
function as<T>(
	who: PiRoamPrincipal,
	fn: (review: Reference<typeof Vcs>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return w.server.host.root(async (ctx) => fn(await ctx.get(Vcs, { session: w.session }), ctx), context, {
		principal: who,
	});
}

/** The session's own worker: its agents. */
function agents(): PiRoamPrincipal {
	return { kind: "worker", session: w.session };
}

describe("admission", () => {
	it("denies a person not present in the session", async () => {
		const outsider = await person(w.server, { name: "Mia", in: [] }, context);
		await refused(as(outsider, async () => {}));
	});
});

describe("the repository", () => {
	it("answers the stack, a range's files and a file's patch from the backend", async () => {
		await as(w.owner, async (review, ctx) => {
			const read = await review.stack({ at: here() }, ctx);
			assert.equal(read.kind, "repository");
			if (read.kind !== "repository") return;
			assert.equal(read.stack.root, w.dir);
			assert.equal(read.stack.base?.name, "main");
			assert.deepEqual(
				read.stack.revisions.map((revision) => revision.kind),
				["working", "commit"],
			);
			const range = { from: read.stack.revisions.at(-1)!.revision, to: read.stack.revisions[0]!.revision };
			const { files } = await review.files({ at: here(), range }, ctx);
			assert.deepEqual(
				files.map((file) => [file.path, file.additions, file.deletions]),
				[["a.txt", 3, 1]],
			);
			const patch = await review.patch({ at: here(), range, path: "a.txt" }, ctx);
			assert.match(patch.text, /^\+four$/m);
		});
	});

	it("answers none for a folder outside any repository", async () => {
		const outside = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-vcs-none-")));
		try {
			await writeFile(join(outside, "x"), "");
			const read = await as(w.owner, (review, ctx) =>
				review.stack({ at: { machine: w.device, folder: outside as FolderPath } }, ctx),
			);
			assert.deepEqual(read, { kind: "none" });
		} finally {
			await rm(outside, { recursive: true, force: true });
		}
	});
});

describe("a session's participant", () => {
	it("reads and comments on the session's repository, and is refused one outside its folders", async () => {
		const ben = await person(w.server, { name: "Ben", in: [w.session], role: "participant" }, context);
		const elsewhere = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-vcs-elsewhere-")));
		try {
			repository(elsewhere);
			await as(ben, async (review, ctx) => {
				assert.equal((await review.stack({ at: here() }, ctx)).kind, "repository");
				const range = { from: "working", to: "working" };
				await review.comment(
					{ at: here(), anchor: { path: "a.txt", side: "new", line: 4, endLine: 4, range }, body: "Why?" },
					ctx,
				);
				await refused(
					review.stack({ at: { machine: w.device, folder: elsewhere as FolderPath } }, ctx),
					"forbidden",
					"outsideFolders",
				);
			});
		} finally {
			await rm(elsewhere, { recursive: true, force: true });
		}
	});
});

describe("comments", () => {
	it("keeps a person's as a draft and an agent's open, its lines read from disk", async () => {
		const range = { from: "working", to: "working" };
		await as(w.owner, (review, ctx) =>
			review.comment(
				{
					at: here(),
					anchor: { path: "a.txt", side: "new", line: 4, endLine: 4, quote: ["four"], range },
					body: "Why?",
				},
				ctx,
			),
		);
		await as(agents(), (review, ctx) =>
			review.comment({ at: here(), anchor: { path: "a.txt", side: "new", line: 2, endLine: 3 }, body: "Note" }, ctx),
		);
		const rows = await as(w.owner, (review, ctx) => review.list({}, ctx));
		assert.deepEqual(
			rows.map((row) => [row.author.kind, row.state, row.anchor.quote, row.anchor.root]),
			[
				["person", "draft", ["four"], w.dir],
				["agent", "open", ["2", "three"], w.dir],
			],
		);
		// The agent named no range: all changes, the oldest commit to the working copy.
		assert.equal(rows[1]?.anchor.range.to, "working");
	});

	it("keeps the name its author has as they write it, on a link from before a rename", async () => {
		const mia = await person(w.server, { name: "Mia", in: [w.session], role: "participant" }, context);
		const runtime = (await w.server.host.registry(ServerRuntime, context)).value;
		const anchor = { path: "a.txt", side: "new", line: 1, endLine: 1 } as const;
		// Held over one link of hers, as her page holds it.
		const review = await (await w.server.client(mia, context)).get(Vcs, { session: w.session }, context);
		const { comment } = await review.comment({ at: here(), anchor, body: "a" }, context);
		runtime.nameLinks(new Map([[mia.person, "Mia Lee"]]));
		await review.comment({ at: here(), anchor, body: "b" }, context);
		await review.reply({ comment, body: "c" }, context);
		assert.deepEqual(
			(await review.list({}, context)).map(({ body, authorName }) => [body, authorName]),
			[
				["a", "Mia"],
				["b", "Mia Lee"],
				["c", "Mia Lee"],
			],
		);
	});

	it("joins a reply to its thread's start, also a reply to a reply", async () => {
		const { comment: start } = await as(agents(), (review, ctx) =>
			review.comment({ at: here(), anchor: { path: "a.txt", side: "new", line: 1, endLine: 1 }, body: "a" }, ctx),
		);
		const { comment: first } = await as(w.owner, (review, ctx) => review.reply({ comment: start, body: "b" }, ctx));
		await as(agents(), (review, ctx) => review.reply({ comment: first, body: "c" }, ctx));
		const rows = await as(w.owner, (review, ctx) => review.list({}, ctx));
		assert.deepEqual(
			rows.map((row) => [row.body, row.parent === "" ? "" : row.parent === start ? "start" : "other"]),
			[
				["a", ""],
				["b", "start"],
				["c", "start"],
			],
		);
	});

	it("lets only a comment's author edit or remove it", async () => {
		const { comment } = await as(agents(), (review, ctx) =>
			review.comment({ at: here(), anchor: { path: "a.txt", side: "new", line: 1, endLine: 1 }, body: "a" }, ctx),
		);
		await refused(
			as(w.owner, (review, ctx) => review.edit({ comment, body: "mine" }, ctx)),
			"forbidden",
			"notYours",
		);
		await refused(
			as(w.owner, (review, ctx) => review.remove({ comment }, ctx)),
			"forbidden",
			"notYours",
		);
		await as(agents(), (review, ctx) => review.edit({ comment, body: "edited" }, ctx));
		assert.equal((await as(w.owner, (review, ctx) => review.list({}, ctx)))[0]?.body, "edited");
		await as(agents(), (review, ctx) => review.remove({ comment }, ctx));
		assert.deepEqual(await as(w.owner, (review, ctx) => review.list({}, ctx)), []);
	});

	it("resolves a whole thread, a person's draft in it staying a draft", async () => {
		const { comment: start } = await as(agents(), (review, ctx) =>
			review.comment({ at: here(), anchor: { path: "a.txt", side: "new", line: 1, endLine: 1 }, body: "a" }, ctx),
		);
		await as(agents(), (review, ctx) => review.reply({ comment: start, body: "b" }, ctx));
		await as(w.owner, (review, ctx) => review.reply({ comment: start, body: "draft" }, ctx));
		await as(w.owner, (review, ctx) => review.resolve({ comment: start, resolved: true }, ctx));
		const rows = await as(w.owner, (review, ctx) => review.list({}, ctx));
		assert.deepEqual(
			rows.map((row) => row.state),
			["resolved", "resolved", "draft"],
		);
	});

	it("stay with an archived session and go with one deleted for good, another session's kept", async () => {
		const things = await thingsStore(w.server.host, context);
		const { session, project } = w;
		const other = sessionOf(
			await things.makeWorkspace(
				{ kind: SessionWorkspace.name, workspace: project, name: "Other", input: {}, by: BY },
				context,
			),
		);
		const anchor = { path: "a.txt", side: "new", line: 1, endLine: 1 } as const;
		for (const each of [session, other])
			await w.server.host.root(
				async (ctx) => (await ctx.get(Vcs, { session: each })).comment({ at: here(), anchor, body: "Note" }, ctx),
				context,
				{ principal: { kind: "worker", session: each } },
			);
		/** What the store keeps of `of`, asked as the server: also of a session that is gone. */
		const kept = (of: SessionId): Promise<readonly Comment[]> =>
			w.server.host.root(async (ctx) => (await ctx.get(CommentsStore, {})).list({ session: of }, ctx), context);
		await things.setArchived({ parent: project, workspace: session, archived: true }, context);
		await things.setArchived({ parent: project, workspace: session, archived: false }, context);
		assert.equal((await as(w.owner, (review, ctx) => review.list({}, ctx))).length, 1, "back from the archive");
		await things.removeWorkspace({ workspace: session }, context);
		await eventually(
			() => kept(session),
			(rows) => rows.length === 0,
		);
		assert.equal((await kept(other)).length, 1, "the other session's stays");
	});

	it("refuses a send without drafts", async () => {
		await refused(
			as(w.owner, (review, ctx) => review.send({ requestId: "r1" }, ctx)),
			"invalid",
			"nothingToSend",
		);
	});
});
