// The Changes pane (`changes-pane.tsx`, `ChangesPane`) on page stand-ins: a repository with no revisions (a clean
// working copy at its base) says nothing changed and asks for no files, rather than showing Loading for ever; one with
// a commit asks for that range's files. The layout picker always keeps one view selected. A new folder is a node of
// the file tree alone, its files asked only when it opens, a file picked in it shown alone; a range of many files shows
// no diffs until one is picked, and a file of many lines waits for a click to open its diff.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type EpochMs,
	type FolderPath,
	ordered,
	sessionOf,
	Translations,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { AgentKind, ConversationInfo, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import type { SidePartProps } from "@earendil-works/p4/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { ChangesPane } from "../changes-pane.tsx";
import { type ChangedFile, type ChangedFiles, type FilePatch, type Revision, type Stack, Vcs } from "../contract.ts";
import { messages } from "../messages.ts";

/** What the pane says of a range with no changes. */
const NOTHING = "Nothing changed in this range.";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = ids.thing("agent", AgentKind);
const main = ids.conversation("1");
const where = { machine: "slayer" as MachineId, folder: "/home/a/pi" as FolderPath };

/** The session's main conversation, idle. */
const conversations = standInRows("conversations", ordered(ConversationInfo, { key: ["conversation"] }), [
	{
		conversation: main,
		name: "main",
		model: null,
		location: null,
		run: { kind: "idle" },
		lastActivityAt: ids.epochMs(1),
	},
]);

/** The session's agent thing: where its main conversation works and its runs (the pane reads both). */
const AGENT = standIn(AgentKind, ({ self, answer }) => ({
	conversations: conversations.list(self, "conversations").value,
	subagents: constant({ rows: [], moreAfter: false }),
	archivedSubagents: constant({ rows: [], moreAfter: false }),
	settings: constant({ rows: [], moreAfter: false }),
	model: constant(null),
	location: constant(where),
	main: constant(main),
	setModel: (args, ctx) => answer("setModel", args, ctx),
	moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
	setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
	setMain: (args, ctx) => answer("setMain", args, ctx),
	addAgent: (args, ctx) => answer("addAgent", args, ctx),
	setTools: (args, ctx) => answer("setTools", args, ctx),
	archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
}));

/** A commit on the branch. */
const COMMIT: Revision = {
	revision: "c0ffee",
	kind: "commit",
	short: "c0ffee",
	title: "Change a thing",
	author: "Anna",
	at: 1 as EpochMs,
};

/** A repository on `main` with `revisions`. */
const stackOf = (revisions: readonly Revision[]): Stack => ({
	root: where.folder,
	backend: "git",
	branch: "main",
	base: { name: "origin/main", revision: "base" },
	revisions: [...revisions],
	cut: false,
});

/** The review: no comments, `stack` as the repository; its other calls recorded and answered by the case. */
function review(stack: Stack): StandIn {
	return {
		serve: (host, calls) => {
			// Every call names the contract and the session's review.
			const of = { contract: Vcs.name, params: { session: sessionOf(session) } };
			host.serve(
				Vcs,
				() => ({
					comments: constant({ rows: [], moreAfter: false }),
					list: async () => [],
					stack: async () => ({ kind: "repository", stack }),
					files: (args, ctx) => calls.answer({ ...of, method: "files", args }, ctx),
					patch: (args, ctx) => calls.answer({ ...of, method: "patch", args }, ctx),
					comment: (args, ctx) => calls.answer({ ...of, method: "comment", args }, ctx),
					reply: (args, ctx) => calls.answer({ ...of, method: "reply", args }, ctx),
					edit: (args, ctx) => calls.answer({ ...of, method: "edit", args }, ctx),
					resolve: (args, ctx) => calls.answer({ ...of, method: "resolve", args }, ctx),
					remove: (args, ctx) => calls.answer({ ...of, method: "remove", args }, ctx),
					send: (args, ctx) => calls.answer({ ...of, method: "send", args }, ctx),
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

const TEXTS = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});

/** The pane's side entry props: it reads no route. */
const PROPS: SidePartProps<undefined> = {
	session: sessionOf(session),
	conversation: main,
	// The pane never reads its route; a real one needs the transcript's host.
	route: undefined as never,
};

/** No changed files. */
const NO_FILES: ChangedFiles = { files: [], folders: [], cut: false };

/** The page with the review of `stack`; `files` answered with `files` (`folder`: the files under it). */
function opened(
	stack: Stack,
	files: (folder: string | undefined) => ChangedFiles = () => NO_FILES,
	patch?: (full: boolean) => FilePatch,
): Promise<PageStandIns> {
	return pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna" },
			facets: [{ name: "vcs-texts", facet: TEXTS }],
			answers: (call) => {
				if (call.method === "files") {
					// SAFETY: the files method records its schema-checked arguments in the untyped call log.
					return files((call.args as { readonly folder?: string }).folder);
				}
				if (call.method === "patch") {
					// SAFETY: FileSection supplies full on every patch call; the log erases its type.
					return patch?.((call.args as { readonly full: boolean }).full);
				}
				return undefined;
			},
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: session,
						kind: SessionWorkspace.name,
						name: "Session",
						things: [{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read"] }],
					},
				],
			},
			serve: [conversations, AGENT, review(stack)],
		},
		context,
	);
}

describe("the range shown", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/** Waits until the pane's notes read `text`. */
	const notes = (text: string) =>
		waitFor(() => assert.equal(document.querySelector("[data-vcs-pane]")?.textContent?.includes(text), true));

	it("says nothing changed for a stack with no revisions, asking for no files", async () => {
		page = await opened(stackOf([]));
		page.render(<ChangesPane {...PROPS} />);
		await notes(NOTHING);
		assert.equal(document.body.textContent?.includes("Loading…"), false);
		assert.deepEqual(
			page.log.calls.filter((call) => call.method === "files"),
			[],
		);
		assert.deepEqual(page.errors, []);
	});

	it("switches between the named diff layouts and cannot turn the selected one off", async () => {
		page = await opened(stackOf([COMMIT]));
		page.render(<ChangesPane {...PROPS} />);
		const unified = await page.screen.findByRole("button", { name: "Unified", pressed: true });
		const split = page.screen.getByRole("button", { name: "Split", pressed: false });
		for (const selected of [split, split, unified]) {
			await page.user.click(selected);
			assert.equal(split.getAttribute("aria-pressed"), String(selected === split));
			assert.equal(unified.getAttribute("aria-pressed"), String(selected === unified));
		}
		assert.deepEqual(page.errors, []);
	});

	it("asks for the files of a stack's range", async () => {
		page = await opened(stackOf([COMMIT]));
		page.render(<ChangesPane {...PROPS} />);
		await notes(NOTHING);
		// StrictMode replays the mount, so the first ask may be made and dropped: every ask is for the one range.
		const asks = page.log.calls.filter((call) => call.method === "files");
		assert.notEqual(asks.length, 0);
		for (const ask of asks)
			assert.deepEqual(ask.args, { at: where, range: { from: COMMIT.revision, to: COMMIT.revision } });
		assert.deepEqual(page.errors, []);
	});
});

/** A changed file at `path`, `lines` lines added. */
const file = (path: string, lines = 1): ChangedFile => ({
	path,
	status: "added",
	additions: lines,
	deletions: 0,
	binary: false,
});

describe("All lines", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("offers context per file, even for one-sided edits, but only Viewed for added, deleted and binary files", async () => {
		page = await opened(stackOf([COMMIT]), () => ({
			files: [
				{ ...file("src/a.ts"), status: "modified" },
				{ ...file("src/b.ts", 0), status: "renamed", previous: "src/c.ts", deletions: 1 },
				file("new.ts"),
				{ ...file("removed.ts", 0), status: "deleted", deletions: 1 },
				{ ...file("image.png", 0), status: "modified", binary: true },
			],
			folders: [],
			cut: false,
		}));
		page.render(<ChangesPane {...PROPS} />);
		const first = await page.screen.findByRole("button", { name: "All lines in src/a.ts", pressed: false });
		const second = page.screen.getByRole("button", { name: "All lines in src/b.ts", pressed: false });
		assert.equal(page.screen.getAllByRole("button", { name: /^All lines/ }).length, 2);
		const viewed = page.screen.getAllByRole("checkbox", { name: "Viewed" });
		assert.equal(viewed.length, 5);
		await page.user.click(viewed[0]!);
		await page.user.click(first);
		assert.equal(first.textContent, "All lines");
		assert.equal(first.getAttribute("aria-pressed"), "true");
		assert.equal(second.getAttribute("aria-pressed"), "false");
		assert.ok(page.screen.getByRole("checkbox", { name: "Viewed", checked: true }) === viewed[0]);
		await page.user.click(viewed[0]!);
		assert.ok(page.screen.getByRole("button", { name: "All lines in src/a.ts", pressed: true }) === first);
		assert.deepEqual(page.errors, []);
	});

	// jsdom has no layout. Report the section as visible in this page's own window only.
	function VisibleSection(tell: (entries: { isIntersecting: boolean }[]) => void) {
		return {
			observe(target: Element) {
				if (target.hasAttribute("data-vcs-file")) tell([{ isIntersecting: true }]);
			},
			disconnect() {},
		};
	}

	it("keeps All lines hidden for a mode change through collapse and Viewed, but rechecks on refresh", async (test) => {
		let modeOnly = true;
		page = await opened(
			stackOf([COMMIT]),
			() => ({ files: [{ ...file("a.txt", 0), status: "modified" }], folders: [], cut: false }),
			() => ({ text: modeOnly ? "old mode 100644\nnew mode 100755\n" : "@@ -1 +1 @@\n-old\n+new\n", cut: false }),
		);
		test.mock.method(window, "IntersectionObserver", VisibleSection);
		page.render(<ChangesPane {...PROPS} />);
		await page.screen.findByText("No change of the text (mode or name only).");
		await page.user.click(page.screen.getByRole("button", { name: "Collapse" }));
		assert.ok(page.screen.queryByRole("button", { name: "All lines in a.txt" }) === null);
		await page.user.click(page.screen.getByRole("button", { name: "Expand" }));
		await page.user.click(page.screen.getByRole("checkbox", { name: "Viewed" }));
		assert.ok(page.screen.queryByRole("button", { name: "All lines in a.txt" }) === null);
		modeOnly = false;
		await page.user.click(page.screen.getByRole("button", { name: "Refresh" }));
		await page.screen.findByRole("button", { name: "All lines in a.txt" });
		assert.deepEqual(page.errors, []);
	});

	it("requests full context and can switch back from a cut patch without saving a comment", async (test) => {
		const requests: boolean[] = [];
		page = await opened(
			stackOf([COMMIT]),
			() => ({ files: [{ ...file("a.txt"), status: "modified" }], folders: [], cut: false }),
			(full) => {
				requests.push(full);
				return { text: full ? "@@ -1 +1,2 @@\n before\n+added\n" : "@@ -1,0 +2 @@\n+added\n", cut: full };
			},
		);
		test.mock.method(window, "IntersectionObserver", VisibleSection);
		page.render(<ChangesPane {...PROPS} />);
		const toggle = await page.screen.findByRole("button", { name: "All lines in a.txt", pressed: false });
		await waitFor(() => assert.ok(document.querySelector('[data-vcs-line="new:2"]')));
		await page.user.click(toggle);
		await page.screen.findByText("This diff is too large to show whole: it ends here.");
		assert.ok(document.querySelector('[data-vcs-line="new:1"]'));
		await page.user.click(document.querySelector('[data-vcs-line="new:2"]')!);
		await page.user.type(page.screen.getByRole("textbox", { name: "Your comment" }), "draft");
		await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
		assert.ok(page.screen.queryByRole("textbox", { name: "Your comment" }) === null);
		assert.equal(
			page.log.calls.some((call) => call.method === "comment"),
			false,
		);
		await page.user.click(toggle);
		await waitFor(() => assert.ok(document.querySelector('[data-vcs-line="new:1"]') === null));
		assert.deepEqual(requests, [false, true, false]);
		assert.equal(toggle.getAttribute("aria-pressed"), "false");
		assert.deepEqual(page.errors, []);
	});
});

describe("large ranges", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/** The diff sections shown, by path. */
	const sections = () =>
		[...document.querySelectorAll("[data-vcs-file]")].map((section) => section.getAttribute("data-vcs-file"));

	/** Whether the section of `path` shows its diff: its chevron's state. */
	const expanded = (path: string) =>
		document.querySelector(`[data-vcs-file="${path}"] [aria-expanded]`)?.getAttribute("aria-expanded");

	it("lists a new folder in the file tree alone, asks for its files when it opens, and shows a picked one", async () => {
		page = await opened(stackOf([COMMIT]), (folder) =>
			folder === undefined
				? { files: [file("src/a.ts")], folders: [{ path: "out", files: 4260 }], cut: false }
				: { files: [file("out/README.md")], folders: [], cut: false },
		);
		page.render(<ChangesPane {...PROPS} />);
		const row = await waitFor(() => {
			const found = document.querySelector("[data-vcs-tree-folder=out]");
			assert.ok(found !== null, "the tree row is drawn");
			return found!;
		});
		assert.equal(row.getAttribute("aria-expanded"), "false");
		assert.deepEqual(sections(), ["src/a.ts"]);
		const folderOf = (args: unknown) => (args as { readonly folder?: string }).folder;
		const folderAsks = () =>
			page!.log.calls.filter((call) => call.method === "files" && folderOf(call.args) !== undefined);
		assert.deepEqual(folderAsks(), []);
		await page.user.click(row);
		const inner = await waitFor(() => {
			const found = document.querySelector('[data-vcs-tree-file="out/README.md"]');
			assert.ok(found !== null, "the tree row is drawn");
			return found!;
		});
		assert.deepEqual(
			folderAsks().map((call) => folderOf(call.args)),
			folderAsks().map(() => "out"),
		);
		await page.user.click(inner);
		await waitFor(() => assert.deepEqual(sections(), ["out/README.md"]));
		await page.user.click(page.screen.getByRole("button", { name: "All files" }));
		await waitFor(() => assert.deepEqual(sections(), ["src/a.ts"]));
		assert.deepEqual(page.errors, []);
	});

	it("shows no diffs for a range of many files until one is picked, then that one alone", async () => {
		const many = Array.from({ length: 101 }, (_, at) => file(`gen/${String(at).padStart(3, "0")}.ts`));
		page = await opened(stackOf([COMMIT]), () => ({ files: many, folders: [], cut: false }));
		page.render(<ChangesPane {...PROPS} />);
		await page.screen.findByText("Many files changed: pick one in the file list to see its diff.");
		assert.deepEqual(sections(), []);
		await page.user.click(document.querySelector('[data-vcs-tree-file="gen/050.ts"]')!);
		await waitFor(() => assert.deepEqual(sections(), ["gen/050.ts"]));
		assert.equal(expanded("gen/050.ts"), "true");
		assert.ok(page.screen.queryByRole("button", { name: "All files" }) === null);
		assert.deepEqual(page.errors, []);
	});

	it("keeps keyboard focus on a file when a refresh starts or stops abbreviating its count", async () => {
		let lines = 999;
		page = await opened(stackOf([COMMIT]), () => ({ files: [file("x", lines)], folders: [], cut: false }));
		page.render(<ChangesPane {...PROPS} />);
		const row = () => document.querySelector<HTMLButtonElement>('[data-vcs-tree-file="x"]');
		await waitFor(() => assert.match(row()?.textContent ?? "", /\+999$/));
		const button = row()!;
		button.focus();
		for (const [count, shown] of [
			[1_000, "+1K"],
			[999, "+999"],
		] as const) {
			lines = count;
			// A background refresh doesn't move focus to Refresh as a pointer click would.
			page.screen.getByRole("button", { name: "Refresh" }).click();
			await waitFor(() => assert.ok(row()?.textContent.endsWith(shown)));
			assert.ok(document.activeElement === button, "the same file button keeps focus");
		}
		assert.deepEqual(page.errors, []);
	});

	it("shortens large line counts only in the file tree and shows the exact counts on the file button", async () => {
		page = await opened(stackOf([COMMIT]), () => ({
			files: [{ ...file("big.ts", 1_234_567), status: "modified", deletions: 12_345 }, file("small.ts", 999)],
			folders: [],
			cut: false,
		}));
		page.render(<ChangesPane {...PROPS} />);
		await waitFor(() => assert.deepEqual(sections(), ["big.ts", "small.ts"]));
		const big = document.querySelector<HTMLButtonElement>('[data-vcs-tree-file="big.ts"]')!;
		const small = document.querySelector('[data-vcs-tree-file="small.ts"]')!;
		assert.match(big.textContent, /big\.ts\+1\.2M−12\.3K$/);
		assert.match(small.textContent, /small\.ts\+999$/);
		assert.equal(small.getAttribute("aria-description"), null);
		assert.match(document.querySelector('[data-vcs-file="big.ts"] header')!.textContent, /\+1234567−12345/);
		assert.match(document.querySelector("[data-vcs-navigator]")!.textContent, /\+1235566−12345/);
		const detail = "Added: 1,234,567 · Removed: 12,345";
		assert.equal(big.getAttribute("aria-description"), detail);
		assert.equal(big.tabIndex, 0);
		assert.ok(big.querySelector("button") === null);
		await page.user.hover(big);
		await page.screen.findByText(detail);
		await page.user.click(big);
		await waitFor(() => assert.equal(expanded("big.ts"), "true"));
		assert.deepEqual(page.errors, []);
	});

	it("opens the diff of a file of many lines only on a click", async () => {
		page = await opened(stackOf([COMMIT]), () => ({
			files: [file("src/a.ts"), file("src/huge.ts", 5000)],
			folders: [],
			cut: false,
		}));
		page.render(<ChangesPane {...PROPS} />);
		await waitFor(() => assert.equal(expanded("src/a.ts"), "true"));
		assert.equal(expanded("src/huge.ts"), "false");
		assert.deepEqual(page.errors, []);
	});
});
