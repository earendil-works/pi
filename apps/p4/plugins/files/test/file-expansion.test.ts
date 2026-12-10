// The `file` mention type's worker side (`file-expansion.ts`, ERNDL-710) over a real environment on a folder of the
// case's own (Durable's `NodeExecutionEnv`, as This device's tools read): readable on the conversation's tools'
// machine while they have an environment; on another machine through the agents' environment there (`envAt` at the
// path's folder), its block saying it lives elsewhere and how to move there; on a machine the agents may not work on,
// or with no machine at all, unavailable with no path and no content, saying why; a text file whole, or its start within the budget's bytes and lines,
// never part of a character, saying where it stopped and how to read on; a folder's entries, folders first, at most
// `FOLDER_NAMES`, saying how many more; an image as one image block of its type, told by its bytes (not its name); a
// binary file only by its size; a link resolved first (to a folder: the folder; to a file: the file, its size); a
// conversation that moved read where it was when asked; a path the machine doesn't find fails with a fixed reason.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT, type Ctx, type P4Principal } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";
import { ids, ROOT_CONVERSATION } from "@earendil-works/p4/v1/testing";
import { NodeExecutionEnv, type SessionObjects } from "@earendil-works/p4/v1/worker";
import type { OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import type { Budget, ExpandAt, Expanded } from "@earendil-works/p4/v1/worker/mentions";
import { expandAt } from "../../mentions/expansion.ts";
import { ELSEWHERE, FILE_EXPANDER, FOLDER_NAMES, NO_MACHINE, NO_WORK } from "../file-expansion.ts";

/** The expander's call scope: only its context is read (the environment's calls). */
const ctx = BACKGROUND_CONTEXT as Ctx<P4Principal>;

const MACHINE = ids.thing("m1") as MachineId;
const OTHER = ids.thing("m2") as MachineId;

/** A mention's budget as the plugin gives one read mention. */
const BUDGET: Budget = { bytes: 50 * 1024, lines: 2_000, images: 1 };

/** A 1x1 PNG. */
const PIXEL = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
	"base64",
);

let dir: string;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-file-mention-")));
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

/**
 * Where the expander reads: the conversation's tools on `MACHINE` in the case's folder, or none (`tools: false`); the
 * agents' environment on each machine of `work` (each location asked recorded in `asked`).
 */
function at(options: { readonly tools?: boolean; readonly work?: readonly MachineId[] } = {}): ExpandAt & {
	readonly asked: Location[];
} {
	const { tools = true, work = [MACHINE] } = options;
	const asked: Location[] = [];
	return {
		// The file type reads nothing of the session's objects.
		objects: undefined as unknown as ExpandAt["objects"],
		conversation: ROOT_CONVERSATION,
		tools: async () =>
			tools
				? { location: { machine: MACHINE, folder: ids.folder(dir) }, env: new NodeExecutionEnv({ cwd: dir }) }
				: undefined,
		envAt: async (location) => {
			asked.push(location);
			return work.includes(location.machine) ? new NodeExecutionEnv({ cwd: location.folder }) : undefined;
		},
		asked,
	};
}

/** `path`'s expansion on `machine` within `budget`. */
const expand = (path: string, budget = BUDGET, machine = MACHINE) =>
	FILE_EXPANDER.expand({ machine, path }, at(), budget, ctx);

/** An expansion's text blocks. */
const texts = (expanded: Expanded) =>
	expanded.kind === "expanded" ? expanded.content.flatMap((block) => (block.type === "text" ? [block.text] : [])) : [];

describe("who may read a file mention", () => {
	it("is the conversation's tools on its machine; one the agents may not work on, or none, is unavailable with why", async () => {
		await writeFile(join(dir, "a.txt"), "secret words");
		const subject = { machine: MACHINE, path: join(dir, "a.txt") };
		assert.deepEqual(await FILE_EXPANDER.available(subject, at(), ctx), { kind: "readable" });
		assert.deepEqual(
			await FILE_EXPANDER.available({ ...subject, machine: OTHER }, at(), ctx),
			{ kind: "unavailable" },
			"m2's mention unreadable",
		);
		const nowhere = at({ tools: false, work: [] });
		assert.deepEqual(await FILE_EXPANDER.available(subject, nowhere, ctx), { kind: "unavailable" });
		assert.deepEqual(
			await expand(join(dir, "a.txt"), BUDGET, OTHER),
			{ kind: "unavailable", reason: NO_WORK },
			"m2's file stays unread",
		);
		assert.deepEqual(
			await FILE_EXPANDER.expand(subject, nowhere, BUDGET, ctx),
			{ kind: "unavailable", reason: NO_MACHINE },
			"without tools: no machine to read with",
		);
	});
});

describe("a file on another machine", () => {
	it("the agents work on is read through their environment there, its block saying how to move there", async () => {
		await writeFile(join(dir, "a.txt"), "words there");
		const there = at({ work: [MACHINE, OTHER] });
		const subject = { machine: OTHER, path: join(dir, "a.txt") };
		assert.deepEqual(await FILE_EXPANDER.available(subject, there, ctx), { kind: "readable" });
		assert.deepEqual(
			await FILE_EXPANDER.expand(subject, there, BUDGET, ctx),
			{
				kind: "expanded",
				attributes: [
					["machine", OTHER],
					["path", join(dir, "a.txt")],
					["note", ELSEWHERE],
				],
				content: [{ type: "text", text: "words there" }],
			},
			"the block says it lives elsewhere",
		);
		assert.deepEqual(there.asked.at(-1), { machine: OTHER, folder: dir }, "asked at the path's folder");
		assert.match(ELSEWHERE, /pi__sessions__session__edit/, "names the tool that moves the location");
	});

	it("is read through the agents' environment when the conversation has no tools", async () => {
		await writeFile(join(dir, "a.txt"), "words");
		const subject = { machine: MACHINE, path: join(dir, "a.txt") };
		const expanded = await FILE_EXPANDER.expand(subject, at({ tools: false }), BUDGET, ctx);
		assert.deepEqual(texts(expanded), ["words"]);
		assert.deepEqual(expanded.kind === "expanded" ? expanded.attributes.at(-1) : undefined, ["note", ELSEWHERE]);
	});
});

describe("a text file", () => {
	it("is read whole within the budget, with its machine and path", async () => {
		await writeFile(join(dir, "deploy.md"), "# Deploy\nstep one\n");
		const expanded = await expand(join(dir, "deploy.md"));
		assert.deepEqual(expanded, {
			kind: "expanded",
			attributes: [
				["machine", MACHINE],
				["path", join(dir, "deploy.md")],
			],
			content: [{ type: "text", text: "# Deploy\nstep one\n" }],
		});
	});

	it("past the budget's lines or bytes, is its start, saying where it stopped and how to read on", async () => {
		await writeFile(join(dir, "long.txt"), Array.from({ length: 10 }, (_, n) => `line ${n + 1}`).join("\n"));
		const byLines = await expand(join(dir, "long.txt"), { ...BUDGET, lines: 3 });
		assert.deepEqual(texts(byLines), ["line 1\nline 2\nline 3"]);
		assert.match(byLines.kind === "expanded" ? (byLines.cut ?? "") : "", /after line 3; read the rest/);
		// "é" is two bytes: a budget of 3 bytes ends before it, never inside it.
		await writeFile(join(dir, "accent.txt"), "abéc");
		const byBytes = await expand(join(dir, "accent.txt"), { ...BUDGET, bytes: 3 });
		assert.deepEqual(texts(byBytes), ["ab"], "never part of a character");
		assert.ok(byBytes.kind === "expanded" && byBytes.cut !== undefined, "says it stopped");
	});

	it("that is no text is told by its size only", async () => {
		await writeFile(join(dir, "blob.bin"), Buffer.from([1, 2, 0, 3]));
		const expanded = await expand(join(dir, "blob.bin"));
		assert.deepEqual(texts(expanded), []);
		assert.equal(expanded.kind === "expanded" ? expanded.cut : undefined, "a binary file of 4 bytes; not shown");
	});
});

describe("a folder", () => {
	it("is its entries, folders first, by name, at most FOLDER_NAMES, saying how many more", async () => {
		await mkdir(join(dir, "src"));
		await writeFile(join(dir, "b.txt"), "");
		await writeFile(join(dir, "a.txt"), "");
		assert.deepEqual(texts(await expand(dir)), ["src/\na.txt\nb.txt"]);
		const big = join(dir, "big");
		await mkdir(big);
		for (let n = 0; n < FOLDER_NAMES + 5; n++) await writeFile(join(big, `f${String(n).padStart(3, "0")}`), "");
		const expanded = await expand(big);
		assert.equal(texts(expanded)[0]!.split("\n").length, FOLDER_NAMES);
		assert.match(expanded.kind === "expanded" ? (expanded.cut ?? "") : "", /^5 more entries/);
	});
});

describe("an image", () => {
	it("is one image block of its type", async () => {
		await writeFile(join(dir, "shot.png"), PIXEL);
		const expanded = await expand(join(dir, "shot.png"));
		assert.deepEqual(expanded.kind === "expanded" ? expanded.content : undefined, [
			{ type: "image", data: PIXEL.toString("base64"), mimeType: "image/png" },
		]);
	});
});

// Opus and Astra, ERNDL-710 review: `fileInfo` doesn't follow a link, so a link to a folder failed and a link to a
// file read as the link.
describe("a link", () => {
	it("to a folder is the folder; to a file is the file, its size the file's", async () => {
		await mkdir(join(dir, "real"));
		await writeFile(join(dir, "real", "inside.txt"), "");
		await symlink(join(dir, "real"), join(dir, "folder-link"));
		assert.deepEqual(texts(await expand(join(dir, "folder-link"))), ["inside.txt"], "the folder's entries");
		await writeFile(join(dir, "blob.bin"), Buffer.alloc(5000, 0));
		await symlink(join(dir, "blob.bin"), join(dir, "file-link"));
		const linked = await expand(join(dir, "file-link"));
		assert.equal(
			linked.kind === "expanded" ? linked.cut : undefined,
			"a binary file of 5000 bytes; not shown",
			"the file's size, not the link's",
		);
	});
});

// Opus and Astra, ERNDL-710 review: an image was told by its name, not its bytes, as Durable's `read` tells it.
describe("what a file is", () => {
	it("is decided by its bytes: a PNG without an extension is an image, text named .png is text", async () => {
		await writeFile(join(dir, "screenshot"), PIXEL);
		const image = await expand(join(dir, "screenshot"));
		assert.deepEqual(
			image.kind === "expanded" ? image.content.map(({ type }) => type) : [],
			["image"],
			"the extensionless PNG read as an image",
		);
		await writeFile(join(dir, "notes.png"), "just words");
		assert.deepEqual(texts(await expand(join(dir, "notes.png"))), ["just words"], "the text named .png read as text");
	});
});

// Opus and Astra, ERNDL-710 review: the location was read twice, so a move between the reads read another machine.
describe("a conversation that moved", () => {
	it("is read where it was when asked: a mention of the machine it left is unavailable", async () => {
		await writeFile(join(dir, "a.txt"), "words");
		let reads = 0;
		const open = {
			location: async () => {
				reads += 1;
				return { machine: reads === 1 ? OTHER : MACHINE, folder: ids.folder(dir) };
			},
			// The agents work only on the machine the conversation moved to.
			env: async (location: Location) =>
				location.machine === OTHER ? new NodeExecutionEnv({ cwd: dir }) : undefined,
		} as unknown as OpenHarness;
		const moved = expandAt(open, undefined as unknown as SessionObjects, ROOT_CONVERSATION);
		const subject = { machine: MACHINE, path: join(dir, "a.txt") };
		assert.deepEqual(await FILE_EXPANDER.expand(subject, moved, BUDGET, ctx), {
			kind: "unavailable",
			reason: NO_WORK,
		});
	});
});

describe("a path the machine doesn't find", () => {
	it("fails with a fixed reason", async () => {
		assert.deepEqual(await expand(join(dir, "gone.txt")), { kind: "failed", reason: "not found on the machine" });
	});
});
