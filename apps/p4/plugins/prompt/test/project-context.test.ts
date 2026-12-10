// The AGENTS.md files kind's harness part (`project-context.ts`, `worker.ts`), given the things an agent holds (real
// references, held as the session's worker on a server with the things plugin, `kindServer`), its section rendered in a
// temporary folder with a home of its own there (the worker's own machine, the server's, has that home too). The
// session's machine is This device (`NodeExecutionEnv`) with its walk stopped at the test's folder, so files in the
// folders above it don't count, or a stand-in for another machine with another home; one case reads through a real
// `NodeExecutionEnv` up to `/`. Pinned: the global file before the working folder's, the folders' from the top down, in
// pi's format; the global file once when the hands are This device (the server's switch deciding it alone), both when
// they are another machine (also at the same path), each by its switch; the working folder's files by theirs; no
// environment, only the server's; a switch turned between two requests followed; a folder's AGENTS.override.md in place
// of its AGENTS.md, the global one's too; a folder's CLAUDE.md where it has no AGENTS.md, the global one's too, and
// never beside its AGENTS.md; every folder's CLAUDE.md watched; a file edited between two requests read again; an empty
// file, a folder with a file's name and a file that can't be read left out; an empty AGENTS.override.md silencing its
// folder; a byte-order mark dropped; a folder reached twice (the working folder in the global folder, or linked to it)
// read once; a relative working folder; a request stopped while reading gives no section; no file or nothing held, no
// section; with a nearer one held below Pi's, the nearer one's switches alone. A heading section (`project_context`),
// then one section per file keyed by its path, on another machine by that machine and its path; none held
// or none found, no section at all, the heading's neither.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	until,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { type ExecutionEnv, NodeExecutionEnv, type PromptSection } from "@earendil-works/p4/v1/worker";
import type { HarnessPart } from "@earendil-works/p4/v1/worker/harness";
import { type KindServer, kindServer } from "../../../test/things/kind-server.ts";
import { within } from "../../../test/until.ts";
import { type AgentsFilesId, AgentsFilesKind, type AgentsFilesSwitches } from "../contract.ts";
import { watchTargets } from "../project-context.ts";
import promptServer from "../server.ts";

/** The prompt plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The session whose agent holds the AGENTS.md files. */
const S1 = ids.session("s1");

/** What the agent reads before the files. */
const HEADING = "Project-specific instructions and guidelines:";

let n: KindServer<typeof AgentsFilesKind>;
let s1: WorkspaceId;
/** The test's folder: the machine's home and the working folders are in it. */
let folder: string;
/** `HOME` before the test, put back after it. */
let home: string | undefined;

beforeEach(async () => {
	n = await kindServer({ name: "pi.prompt", root: ROOT, server: promptServer }, AgentsFilesKind, context);
	s1 = await n.workspace(S1);
	folder = await realpath(await mkdtemp(join(tmpdir(), "p4-agents-files-")));
	home = process.env.HOME;
	// The environment resolves `~` with Node's `homedir()`, which reads `HOME`.
	process.env.HOME = join(folder, "home");
});

afterEach(async () => {
	if (home === undefined) delete process.env.HOME;
	else process.env.HOME = home;
	await rm(folder, { recursive: true, force: true });
	await n.close();
});

/** Writes each file of `files` (paths below the test's folder) with its text. */
async function write(files: Readonly<Record<string, string>>): Promise<void> {
	for (const [path, text] of Object.entries(files)) {
		await mkdir(dirname(join(folder, path)), { recursive: true });
		await writeFile(join(folder, path), text);
	}
}

/**
 * An environment on This device working in `path` below the test's folder (made if missing), whose walk up stops at
 * that folder: files in the folders above it, which the test doesn't own, are never read. `cwd` names its working
 * folder as given, `path`'s full path when left out.
 */
async function envIn(path: string, cwd = join(folder, path)): Promise<NodeExecutionEnv> {
	await mkdir(join(folder, path), { recursive: true });
	const env = new NodeExecutionEnv({ cwd });
	const joinPath = env.joinPath.bind(env);
	return Object.assign(env, {
		joinPath: (parts: string[], ctx: Context) =>
			parts.length === 2 && parts[0] === folder && parts[1] === ".."
				? Promise.resolve({ ok: true as const, value: folder })
				: joinPath(parts, ctx),
	});
}

/**
 * An environment on another machine, working in `path` below the test's folder: its home is `home` there, and its files
 * are its own (an id of its own), as remote hands' are.
 */
async function otherMachine(path: string, home: string): Promise<ExecutionEnv> {
	const env = await envIn(path);
	const absolutePath = env.absolutePath.bind(env);
	return Object.assign(env, {
		id: "other-machine",
		absolutePath: (at: string, ctx: Context) =>
			absolutePath(at.startsWith("~/") ? join(folder, home, at.slice(2)) : at, ctx),
	});
}

/** A file as the section shows it: `path` below the test's folder, with `text`. */
const shown = (path: string, text: string) =>
	`<project_instructions path="${join(folder, path)}">\n${text}\n</project_instructions>`;

/** The section's text for `files` (each from `shown`): the heading, then the files. */
const expected = (...files: string[]) => [HEADING, ...files].join("\n\n");

/** The part's sections, as a list (`Array.isArray` narrows a readonly array to `any[]`, so the single one is cast). */
const sections = (part: HarnessPart): readonly PromptSection[] =>
	part.prompt === undefined ? [] : Array.isArray(part.prompt) ? part.prompt : [part.prompt as PromptSection];

/**
 * What `part`'s sections render together for a request with `env` under `ctx` (they read no other field of Durable's
 * input): the heading, then the files' sections shown, their texts joined as pi's one section's text is; `undefined`
 * where no file applies (the heading left out).
 */
async function rendered(part: HarnessPart, env: ExecutionEnv | undefined, ctx: Context = context) {
	const all = sections(part);
	assert.equal(all[0]?.key, "project_context", "the heading section first");
	const input = { env } as never;
	const texts = await Promise.all(all.map((section) => section.render(input, ctx)));
	if (texts[0] === undefined) return undefined;
	return texts.filter((text) => text !== undefined).join("\n\n");
}

/** The keys of `part`'s file sections, after the heading's. */
const fileKeys = (part: HarnessPart) =>
	sections(part)
		.slice(1)
		.map(({ key }) => key);

/**
 * What the sections render for a request with `env`, s1's agent holding a new AGENTS.md files thing there with
 * `switches` (the others on): given twice, as the harness gives the part again once the loads know the files the first
 * request read.
 */
async function renderedIn(env: ExecutionEnv | undefined, switches: Partial<AgentsFilesSwitches> = {}) {
	const thing = await n.thingIn(s1, "AGENTS.md files", switches);
	await known(thing, env);
	return n.giving({ session: S1, workspace: s1 }, [thing], async (part) => rendered(part, env));
}

/** Renders `thing`'s part once with `env`, so the loads know the files it reads (the next part given has their sections). */
async function known(thing: AgentsFilesId, env: ExecutionEnv | undefined): Promise<void> {
	await n.giving({ session: S1, workspace: s1 }, [thing], async (part) => rendered(part, env));
}

/** The global file the tests write, as the section shows it. */
const GLOBAL = () => shown("home/.pi/p4/AGENTS.md", "Answer briefly.");

describe("the AGENTS.md files kind's harness part", () => {
	it("puts the global file before the working folder's", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly.", "work/AGENTS.md": "Use pnpm." });
		assert.equal(
			await renderedIn(await envIn("work")),
			expected(GLOBAL(), shown("work/AGENTS.md", "Use pnpm.")),
			"the global file comes first",
		);
	});

	it("puts each folder's file from the top down to the working folder", async () => {
		await write({ "work/AGENTS.md": "Run the tests before committing.", "work/webshop/AGENTS.md": "Use pnpm." });
		assert.equal(
			await renderedIn(await envIn("work/webshop")),
			expected(
				shown("work/AGENTS.md", "Run the tests before committing."),
				shown("work/webshop/AGENTS.md", "Use pnpm."),
			),
			"the folders' files come from the top down",
		);
	});

	it("reads through a real environment on This device: the global file first, the working folder's last", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly.", "work/AGENTS.md": "Use pnpm." });
		await mkdir(join(folder, "work"), { recursive: true });
		// The walk goes up to `/`: files in the folders above the test's folder may come between.
		const text = await renderedIn(new NodeExecutionEnv({ cwd: join(folder, "work") }));
		assert.ok(text?.startsWith(expected(GLOBAL())), "the global file first");
		assert.ok(text?.endsWith(shown("work/AGENTS.md", "Use pnpm.")), "the working folder's file last");
	});

	it("reads the global file of both machines when the session works on another one, the server's first", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly.", "remote/.pi/p4/AGENTS.md": "Answer in German." });
		assert.equal(
			await renderedIn(await otherMachine("work", "remote")),
			expected(GLOBAL(), shown("remote/.pi/p4/AGENTS.md", "Answer in German.")),
		);
	});

	it("reads both global files when the other machine's is at the same path", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly." });
		assert.equal(
			await renderedIn(await otherMachine("work", "home")),
			expected(GLOBAL(), GLOBAL()),
			"the same path on two machines is two files",
		);
	});

	// A request whose location is not known: the other machine is named by its environment's id (`other-machine`).
	it("keys a file on the server's machine by its path, one on another machine by that machine and its path", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly.", "work/AGENTS.md": "Use pnpm." });
		const env = await otherMachine("work", "home");
		const thing = await n.thingIn(s1, "AGENTS.md files");
		await known(thing, env);
		const global = join(folder, "home/.pi/p4/AGENTS.md");
		await n.giving({ session: S1, workspace: s1 }, [thing], async (part) =>
			assert.deepEqual(
				fileKeys(part),
				[global, `other-machine:${global}`, `other-machine:${join(folder, "work/AGENTS.md")}`],
				"keyed by machine and path",
			),
		);
	});

	it("leaves out the server's global file with its switch off", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly.", "remote/.pi/p4/AGENTS.md": "Answer in German." });
		assert.equal(
			await renderedIn(await otherMachine("work", "remote"), { serverGlobal: false }),
			expected(shown("remote/.pi/p4/AGENTS.md", "Answer in German.")),
			"the server's global file follows its switch",
		);
	});

	it("leaves out the session machine's global file with its switch off", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly.", "remote/.pi/p4/AGENTS.md": "Answer in German." });
		assert.equal(
			await renderedIn(await otherMachine("work", "remote"), { machineGlobal: false }),
			expected(GLOBAL()),
			"the session machine's global file follows its switch",
		);
	});

	it("on This device, leaves out the global file with the server's switch off", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly." });
		assert.equal(
			await renderedIn(await envIn("work"), { serverGlobal: false }),
			undefined,
			"on This device the server's switch decides the global file alone",
		);
	});

	it("on This device, keeps the global file with the session machine's switch off", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly." });
		assert.equal(await renderedIn(await envIn("work"), { machineGlobal: false }), expected(GLOBAL()));
	});

	it("reads by the nearest one held: a nearer one replaces Pi's", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly.", "work/AGENTS.md": "Use pnpm." });
		const env = await envIn("work");
		const one = await n.host.get(OneThing, { kind: AgentsFilesKind.name }, context);
		const pi = ids.thing(await until(one.thing, (id) => id !== "", within("Pi's", context)), AgentsFilesKind);
		// The nearer one reads the working folder's file alone, Pi's the global one.
		const own = await n.thingIn(s1, "Own", { serverGlobal: false, machineGlobal: false });
		// The agents hold both, nearest last: the section is the nearer one's alone.
		await known(pi, env);
		await n.giving({ session: S1, workspace: s1 }, [pi, own], async (part) =>
			assert.equal(
				await rendered(part, env),
				expected(shown("work/AGENTS.md", "Use pnpm.")),
				"the nearer one's switches alone",
			),
		);
	});

	it("leaves out the working folder's files with their switch off", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly.", "work/AGENTS.md": "Use pnpm." });
		assert.equal(
			await renderedIn(await envIn("work"), { workingFolder: false }),
			expected(GLOBAL()),
			"the working folder's files follow their switch",
		);
	});

	it("reads only the server's global file when the session has no machine", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly." });
		assert.equal(await renderedIn(undefined), expected(GLOBAL()));
	});

	it("follows a switch turned since the part was given", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly.", "work/AGENTS.md": "Use pnpm." });
		const env = await envIn("work");
		const ann = await n.person("Ann", s1);
		const thing = await n.thingIn(s1, "AGENTS.md files");
		await known(thing, env);
		await n.giving({ session: S1, workspace: s1 }, [thing], async (part, ctx, held) => {
			await n.holding(ann, s1, thing, (anns, annCtx) => anns.set!({ workingFolder: false }, annCtx));
			await until(held[0]!.ref.workingFolder!, (on) => !on, within("the agent's switch", ctx));
			assert.equal(await rendered(part, env), expected(GLOBAL()));
		});
	});

	it("reads a folder's AGENTS.override.md in place of its AGENTS.md", async () => {
		await write({ "work/AGENTS.override.md": "Use pnpm.", "work/AGENTS.md": "Use npm." });
		assert.equal(
			await renderedIn(await envIn("work")),
			expected(shown("work/AGENTS.override.md", "Use pnpm.")),
			"a folder's AGENTS.override.md comes in place of its AGENTS.md",
		);
	});

	it("reads the global AGENTS.override.md in place of the global AGENTS.md", async () => {
		await write({
			"home/.pi/p4/AGENTS.override.md": "Answer in German.",
			"home/.pi/p4/AGENTS.md": "Answer briefly.",
		});
		assert.equal(
			await renderedIn(await envIn("work")),
			expected(shown("home/.pi/p4/AGENTS.override.md", "Answer in German.")),
		);
	});

	it("reads a folder's CLAUDE.md when it has no AGENTS.md", async () => {
		await write({ "work/CLAUDE.md": "Use pnpm." });
		assert.equal(
			await renderedIn(await envIn("work")),
			expected(shown("work/CLAUDE.md", "Use pnpm.")),
			"a folder without AGENTS.md gives its CLAUDE.md",
		);
	});

	it("reads only a folder's AGENTS.md when it also has a CLAUDE.md", async () => {
		await write({ "work/AGENTS.md": "Use pnpm.", "work/CLAUDE.md": "Use npm." });
		assert.equal(
			await renderedIn(await envIn("work")),
			expected(shown("work/AGENTS.md", "Use pnpm.")),
			"a folder's AGENTS.md comes in place of its CLAUDE.md",
		);
	});

	it("reads the global CLAUDE.md when there is no global AGENTS.md", async () => {
		await write({ "home/.pi/p4/CLAUDE.md": "Answer briefly." });
		assert.equal(await renderedIn(await envIn("work")), expected(shown("home/.pi/p4/CLAUDE.md", "Answer briefly.")));
	});

	it("reads the files again at each request: an edited file shows up in the next one", async () => {
		await write({ "work/AGENTS.md": "Use npm." });
		const env = await envIn("work");
		const thing = await n.thingIn(s1, "AGENTS.md files");
		await known(thing, env);
		await n.giving({ session: S1, workspace: s1 }, [thing], async (part) => {
			assert.equal(await rendered(part, env), expected(shown("work/AGENTS.md", "Use npm.")));
			await write({ "work/AGENTS.md": "Use pnpm." });
			assert.equal(await rendered(part, env), expected(shown("work/AGENTS.md", "Use pnpm.")));
		});
	});

	it("leaves out an empty file", async () => {
		await write({ "work/AGENTS.md": "", "work/webshop/AGENTS.md": "Use pnpm." });
		assert.equal(
			await renderedIn(await envIn("work/webshop")),
			expected(shown("work/webshop/AGENTS.md", "Use pnpm.")),
			"an empty file is left out",
		);
	});

	it("an empty AGENTS.override.md silences its folder's AGENTS.md", async () => {
		await write({ "work/AGENTS.override.md": "", "work/AGENTS.md": "Use npm." });
		assert.equal(
			await renderedIn(await envIn("work")),
			undefined,
			"an empty override leaves its folder without a file",
		);
	});

	it("drops a byte-order mark at the start of a file", async () => {
		await write({ "work/AGENTS.md": "\uFEFFUse pnpm." });
		assert.equal(
			await renderedIn(await envIn("work")),
			expected(shown("work/AGENTS.md", "Use pnpm.")),
			"a byte-order mark is dropped",
		);
	});

	it("skips a folder named AGENTS.override.md and reads the AGENTS.md beside it", async () => {
		await write({ "work/AGENTS.override.md/notes.txt": "not a file", "work/AGENTS.md": "Use pnpm." });
		assert.equal(
			await renderedIn(await envIn("work")),
			expected(shown("work/AGENTS.md", "Use pnpm.")),
			"a name that isn't a file gives way to the next",
		);
	});

	it(
		"skips a file it may not read and reads the AGENTS.md beside it",
		{ skip: process.getuid?.() === 0 ? "root reads any file" : false },
		async () => {
			await write({ "work/AGENTS.override.md": "secret", "work/AGENTS.md": "Use pnpm." });
			await chmod(join(folder, "work/AGENTS.override.md"), 0o000);
			assert.equal(await renderedIn(await envIn("work")), expected(shown("work/AGENTS.md", "Use pnpm.")));
		},
	);

	it("shows the global file once when the agent works in its folder", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly." });
		assert.equal(
			await renderedIn(await envIn("home/.pi/p4")),
			expected(GLOBAL()),
			"a folder reached twice is read once",
		);
	});

	it("shows the global file once, at its own path, when the working folder is a link to its folder", async () => {
		await write({ "home/.pi/p4/AGENTS.md": "Answer briefly." });
		await symlink(join(folder, "home/.pi/p4"), join(folder, "linked"));
		assert.equal(await renderedIn(await envIn("linked")), expected(GLOBAL()), "a linked folder is read once");
	});

	it("walks up from a working folder given relative to the worker's own", async () => {
		await write({ "work/AGENTS.md": "Use pnpm.", "work/work/AGENTS.md": "Wrong folder." });
		const env = await envIn("work", "work");
		// The worker's own folder is the test's, so `work` names `work` there: resolved twice it would name `work/work`.
		const own = process.cwd();
		process.chdir(folder);
		try {
			assert.equal(
				await renderedIn(env),
				expected(shown("work/AGENTS.md", "Use pnpm.")),
				"a relative working folder is resolved once",
			);
		} finally {
			process.chdir(own);
		}
	});

	it("watches every folder's CLAUDE.md, so one created later is noticed", async () => {
		const targets = (await watchTargets(await envIn("work"), true, context)).map(({ path }) => path);
		for (const path of ["home/.pi/p4/CLAUDE.md", "CLAUDE.md", "work/CLAUDE.md"]) {
			assert.ok(targets.includes(join(folder, path)), `${path} is watched`);
		}
	});

	it("has no section when no AGENTS.md file is found", async () => {
		assert.equal(await renderedIn(await envIn("work")), undefined);
	});

	it("gives no section from what it had read when the request is stopped while reading", async () => {
		await write({ "work/AGENTS.md": "Use pnpm.", "work/webshop/AGENTS.md": "Use npm." });
		const env = await envIn("work/webshop");
		// Every read waits at the gate until the request is stopped.
		const reading = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const read = env.readTextFile.bind(env);
		Object.assign(env, {
			readTextFile: async (...args: Parameters<NodeExecutionEnv["readTextFile"]>) => {
				reading.resolve();
				await gate.promise;
				return read(...args);
			},
		});
		const thing = await n.thingIn(s1, "AGENTS.md files", { serverGlobal: false });
		await n.giving({ session: S1, workspace: s1 }, [thing], async (part) => {
			const stop = new AbortController();
			const render = rendered(part, env, withAbortSignal(stop.signal, context));
			await reading.promise;
			stop.abort(new Error("stopped"));
			gate.resolve();
			await assert.rejects(render, /stopped/, "a request stopped while reading gives no section");
		});
	});

	it("sends no section when the session holds no AGENTS.md files thing", async () => {
		await n.giving({ session: S1, workspace: s1 }, [] as AgentsFilesId[], async (part) => {
			assert.deepEqual([part.tools, part.description], [undefined, undefined]);
			assert.equal(await rendered(part, undefined), undefined, "no section, the heading's neither");
		});
	});
});
