// The Changes pane (`changes-pane.tsx`, `ChangesPane`) on page stand-ins: a repository with no revisions (a clean
// working copy at its base) says nothing changed and asks for no files, rather than showing Loading for ever; one with
// a commit asks for that range's files. With uncommitted changes and commits it opens on the uncommitted ones, the
// branch's a switch away; the branch lists its newest commits, the rest on a click. The layout picker always keeps one
// view selected. A new folder is a node of
// the file tree alone, its files asked only when it opens, a file picked in it shown alone; a range of many files shows
// no diffs until one is picked, and a file of many lines waits for a click to open its diff. A refresh reconciles
// the picked file. Comment forms follow their lines and threads, never stale reads or the layout.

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
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentKind, ConversationInfo, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, ErrorLine } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { ChangesPane } from "../changes-pane.tsx";
import {
	type ChangedFile,
	type ChangedFiles,
	type Comment,
	type CommentId,
	type FilePatch,
	type Revision,
	type Stack,
	Vcs,
} from "../contract.ts";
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

/** The working copy, while it has changes. */
const WORKING: Revision = { revision: "working", kind: "working", short: "", title: "", author: "", at: 1 as EpochMs };

/** A repository on `main` with `revisions`. */
const stackOf = (revisions: readonly Revision[]): Stack => ({
	root: where.folder,
	backend: "git",
	branch: "main",
	base: { name: "origin/main", revision: "base" },
	revisions: [...revisions],
	cut: false,
});

/** The review: `stack` as the repository; its other calls recorded and answered by the case. */
function review(stack: Stack, comments: Comment[]): StandIn {
	return {
		serve: (host, calls) => {
			// Every call names the contract and the session's review.
			const of = { contract: Vcs.name, params: { session: sessionOf(session) } };
			host.serve(
				Vcs,
				() => ({
					comments: constant({ rows: comments, moreAfter: false }),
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

/** The pane's side entry props: its route names no conversation, so it shows the view's own. */
const PROPS: SidePartProps<ConversationKey | undefined> = {
	session: sessionOf(session),
	conversation: main,
	route: { value: undefined, inner: [], go: () => {}, replace: () => {} },
};

/** No changed files. */
const NO_FILES: ChangedFiles = { files: [], folders: [], cut: false };

/** The page with the review of `stack`; `files` answered with `files` (`folder`: the files under it). */
function opened(
	stack: Stack,
	files: (folder: string | undefined) => ChangedFiles | Promise<ChangedFiles> = () => NO_FILES,
	patch?: (full: boolean) => FilePatch | Promise<FilePatch>,
	comments: Comment[] = [],
	saving?: Promise<void>,
): Promise<PageStandIns> {
	return pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna" },
			facets: [{ name: "vcs-texts", facet: TEXTS }],
			components: [componentOf(ErrorLine, ({ text }) => (text === undefined ? null : <p>{text}</p>))],
			answers: async (call) => {
				if (call.method === "files") {
					// SAFETY: the files method records its schema-checked arguments in the untyped call log.
					return files((call.args as { readonly folder?: string }).folder);
				}
				if (call.method === "patch") {
					// SAFETY: FileSection supplies full on every patch call; the log erases its type.
					return patch?.((call.args as { readonly full: boolean }).full);
				}
				if (call.method === "reply" || call.method === "edit") await saving;
				if (call.method === "comment" || call.method === "reply") return { comment: "c" };
				if (call.method === "edit") return null;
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
			serve: [conversations, AGENT, review(stack, comments)],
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

	/** The range of the last ask for files. */
	const lastRange = () => page!.log.calls.filter((call) => call.method === "files").at(-1)?.args;

	it("opens on the uncommitted changes of a branch with commits, and shows the branch on a switch", async () => {
		page = await opened(stackOf([WORKING, OTHER, COMMIT]));
		page.render(<ChangesPane {...PROPS} />);
		await page.screen.findByRole("button", { name: "Uncommitted", pressed: true });
		await waitFor(() => assert.deepEqual(lastRange(), { at: where, range: { from: "working", to: "working" } }));
		assert.equal(document.querySelector("[data-vcs-revision]") === null, true);
		await page.user.click(page.screen.getByRole("button", { name: "Branch" }));
		await waitFor(() => assert.deepEqual(lastRange(), { at: where, range: { from: "c0ffee", to: "working" } }));
		assert.deepEqual(
			[...document.querySelectorAll("[data-vcs-revision]")].map((row) => row.getAttribute("data-vcs-revision")),
			["abc123", "c0ffee"],
		);
		assert.deepEqual(page.errors, []);
	});

	it("has no switch without both uncommitted changes and commits", async () => {
		page = await opened(stackOf([WORKING]));
		page.render(<ChangesPane {...PROPS} />);
		await waitFor(() => assert.deepEqual(lastRange(), { at: where, range: { from: "working", to: "working" } }));
		assert.equal(document.querySelector("[data-vcs-scope]") === null, true);
		assert.deepEqual(page.errors, []);
	});

	it("lists the newest commits and the rest on a click", async () => {
		const commits = Array.from({ length: 7 }, (_, index) => ({
			...COMMIT,
			revision: `c${index}`,
			short: `c${index}`,
		}));
		page = await opened(stackOf(commits));
		page.render(<ChangesPane {...PROPS} />);
		const rows = () => document.querySelectorAll("[data-vcs-revision]").length;
		await waitFor(() => assert.equal(rows(), 5));
		await page.user.click(page.screen.getByRole("button", { name: "Show all 7 commits" }));
		assert.equal(rows(), 7);
		assert.equal(document.querySelector("[data-vcs-all-commits]") === null, true);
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

// jsdom has no layout. Report the section as visible in this page's own window only.
function VisibleSection(tell: (entries: { isIntersecting: boolean }[]) => void) {
	return {
		observe(target: Element) {
			if (target.hasAttribute("data-vcs-file")) tell([{ isIntersecting: true }]);
		},
		disconnect() {},
	};
}

const OTHER = { ...COMMIT, revision: "abc123", short: "abc123" };
const ONE_FILE: ChangedFiles = { ...NO_FILES, files: [{ ...file("a.txt"), status: "modified" }] };
const PATCH: FilePatch = { text: "@@ -1 +1 @@\n-old\n+first\n", cut: false };

describe("inline drafts", () => {
	const comment: Comment = {
		// SAFETY: a valid stand-in for the id the server minted.
		comment: "a" as CommentId,
		parent: "",
		body: "original",
		at: ids.epochMs(1),
		authorName: "Anna",
		state: "draft",
		author: { kind: "person", person: ids.person("anna") },
		anchor: {
			machine: where.machine,
			root: where.folder,
			path: "a.txt",
			side: "new",
			line: 1,
			endLine: 1,
			quote: ["first"],
			range: { from: COMMIT.revision, to: COMMIT.revision },
		},
	};
	let page: PageStandIns;

	afterEach(async () => {
		await page.close(context);
	});

	async function startNote() {
		page.render(<ChangesPane {...PROPS} />);
		await page.screen.findByText("first");
		await page.user.click(document.querySelector('[data-vcs-line="new:1"]')!);
		assert.ok(document.activeElement === document.querySelector("[data-vcs-comment-text]"));
		await page.user.keyboard("new note");
	}

	const saves = () => page.log.calls.filter((call) => call.method === "comment").map((call) => call.args);
	const save = () => page.user.click(document.querySelector("[data-vcs-comment-save]")!);

	it("cannot save old lines against the next revision during either read or after it arrives", async (test) => {
		const files = Promise.withResolvers<ChangedFiles>();
		const patch = Promise.withResolvers<FilePatch>();
		let switched = false;
		page = await opened(
			stackOf([OTHER, COMMIT]),
			() => (switched ? files.promise : ONE_FILE),
			() => (switched ? patch.promise : PATCH),
		);
		test.mock.method(window, "IntersectionObserver", VisibleSection);
		await startNote();
		switched = true;
		try {
			await page.user.click(document.querySelector('[data-vcs-revision="abc123"]')!);
			await waitFor(() => assert.ok(document.querySelector("[data-vcs-file-list][data-stale]")));
			const oldNote = document.querySelector("textarea")!;
			assert.ok(oldNote.closest("[inert]"), "the previous file list cannot take edits");
			await save();
			files.resolve(ONE_FILE);
			await waitFor(() => assert.ok(document.querySelector("[data-vcs-file-list]:not([data-stale])")));
			assert.ok(oldNote.isConnected && oldNote.closest("[inert]"), "the previous patch cannot take edits");
			await page.user.click(document.querySelector('[data-vcs-line="old:1"]')!);
			await save();
			assert.deepEqual(saves(), []);
			assert.equal(document.querySelector("textarea")?.value, "new note");
		} finally {
			files.resolve(ONE_FILE);
			patch.resolve({ text: "@@ -1 +1 @@\n-old\n+second\n", cut: false });
		}
		await page.screen.findByText("second");
		assert.ok(!document.querySelector("textarea, [data-selected]"));
		await page.user.click(document.querySelector('[data-vcs-line="new:1"]')!);
		await page.user.keyboard("next");
		await save();
		await waitFor(() =>
			assert.deepEqual(saves(), [
				{
					at: where,
					body: "next",
					anchor: {
						path: "a.txt",
						side: "new",
						line: 1,
						endLine: 1,
						quote: ["second"],
						range: { from: "abc123", to: "abc123" },
					},
				},
			]),
		);
	});

	for (const form of ["note", "reply"] as const) {
		it(`keeps typing in a ${form} through a background refresh without reclaiming focus`, async (test) => {
			const files = Promise.withResolvers<ChangedFiles>();
			const patch = Promise.withResolvers<FilePatch>();
			let refreshing = false;
			page = await opened(
				stackOf([COMMIT]),
				() => (refreshing ? files.promise : ONE_FILE),
				() => (refreshing ? patch.promise : PATCH),
				[comment],
			);
			test.mock.method(window, "IntersectionObserver", VisibleSection);
			page.render(<ChangesPane {...PROPS} />);
			await page.screen.findByText("first");
			await page.user.click(
				document.querySelector(form === "note" ? '[data-vcs-line="new:1"]' : "[data-vcs-reply]")!,
			);
			await page.user.keyboard("new text");
			const editor = document.querySelector("textarea")!;
			editor.setSelectionRange(0, 3);
			const button = document.querySelector<HTMLButtonElement>("[data-vcs-comment-save]")!;
			const refresh = document.querySelector<HTMLButtonElement>("[data-vcs-refresh]")!;
			const edit = document.querySelector<HTMLButtonElement>("[data-vcs-edit]")!;
			// jsdom reports support but doesn't apply CSS interactivity. Exercise the native fallback.
			test.mock.method(window.CSS, "supports", () => false);
			const line = document.querySelector<HTMLButtonElement>('[data-vcs-line="old:1"]')!;
			refreshing = true;
			try {
				// Unlike a pointer click, a background refresh doesn't move focus to Refresh.
				refresh.click();
				await waitFor(() => assert.ok(document.querySelector("[data-vcs-file-list][data-stale]")));
				// Browsers blur a field when its ancestor becomes inert. jsdom doesn't.
				assert.ok(!editor.closest("[inert]"));
				assert.ok(button.disabled && edit.disabled);
				assert.ok(line.disabled);
				assert.ok(document.activeElement === editor);
				await page.user.keyboard("more");
				assert.equal(editor.value, "more text");
				files.resolve(ONE_FILE);
				await waitFor(() => assert.ok(document.querySelector("[data-vcs-file-list]:not([data-stale])")));
				assert.ok(!editor.closest("[inert]"));
				assert.ok(button.disabled && edit.disabled);
				assert.ok(line.disabled);
				assert.ok(document.activeElement === editor);
				await page.user.keyboard("!");
				assert.equal(editor.value, "more! text");
				if (form === "reply") refresh.focus();
			} finally {
				files.resolve(ONE_FILE);
				patch.resolve(PATCH);
			}
			await waitFor(() => assert.equal(button.disabled, false));
			assert.equal(line.disabled, false);
			assert.ok(document.activeElement === (form === "reply" ? refresh : editor));
			assert.equal(editor.selectionStart, 5);
			assert.equal(editor.selectionEnd, 5);
		});
	}

	it("keeps independent new, reply and edit forms through both layouts until cancelled or saved", async (test) => {
		page = await opened(
			stackOf([COMMIT]),
			() => ONE_FILE,
			() => PATCH,
			[comment],
		);
		test.mock.method(window, "IntersectionObserver", VisibleSection);
		await startNote();
		await page.user.click(document.querySelector("[data-vcs-reply]")!);
		await page.user.keyboard("answer");
		await page.user.click(document.querySelector("[data-vcs-edit]")!);
		await page.user.keyboard("{End} edited");
		const texts = () => [...document.querySelectorAll("textarea")].map((area) => area.value);
		for (const layout of ["split", "unified"]) {
			await page.user.click(document.querySelector(`[data-vcs-layout="${layout}"]`)!);
			assert.deepEqual(texts(), ["original edited", "answer", "new note"]);
		}
		await save();
		await waitFor(() => assert.deepEqual(texts(), ["answer", "new note"]));
		await save();
		await waitFor(() => assert.deepEqual(texts(), ["new note"]));
		await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
		await page.user.click(document.querySelector('[data-vcs-line="new:1"]')!);
		assert.deepEqual(texts(), [""]);
		assert.deepEqual(saves(), []);
		assert.deepEqual(
			page.log.calls.filter((call) => call.method === "edit" || call.method === "reply").map((call) => call.args),
			[
				{ comment: "a", body: "original edited" },
				{ comment: "a", body: "answer" },
			],
		);
	});

	for (const form of ["reply", "edit", "edit reply"] as const) {
		it(`a late ${form} save cannot close a new opening`, async (test) => {
			const saving = Promise.withResolvers<void>();
			// SAFETY: the stand-in server's id for the reply.
			const reply = { ...comment, comment: "b" as CommentId, parent: comment.comment };
			page = await opened(
				stackOf([COMMIT]),
				() => ONE_FILE,
				() => PATCH,
				[comment, reply],
				saving.promise,
			);
			test.mock.method(window, "IntersectionObserver", VisibleSection);
			page.render(<ChangesPane {...PROPS} />);
			await page.screen.findByText("first");
			const open = () =>
				page.user.click(
					document.querySelector(
						form === "reply"
							? "[data-vcs-reply]"
							: form === "edit"
								? "[data-vcs-edit]"
								: "[data-vcs-thread] article [data-vcs-edit]",
					)!,
				);
			let disabled: boolean | undefined;
			try {
				await open();
				await page.user.keyboard("{End}earlier");
				await save();
				await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
				await page.user.click(document.querySelector('[data-vcs-layout="split"]')!);
				await open();
				await page.user.clear(document.querySelector("textarea")!);
				await page.user.keyboard("subsequent");
				disabled = document.querySelector<HTMLButtonElement>("[data-vcs-comment-save]")?.disabled;
			} finally {
				saving.resolve();
			}
			await page.user.click(document.querySelector('[data-vcs-layout="unified"]')!);
			assert.equal(document.querySelector("textarea")?.value, "subsequent");
			assert.equal(disabled, false);
			await save();
			await waitFor(() => assert.ok(!document.querySelector("textarea")));
			const method = form === "reply" ? "reply" : "edit";
			const target = form === "edit reply" ? reply.comment : comment.comment;
			assert.deepEqual(
				page.log.calls.filter((call) => call.method === method).map((call) => call.args),
				[
					{ comment: target, body: form === "reply" ? "earlier" : "originalearlier" },
					{ comment: target, body: "subsequent" },
				],
			);
		});
	}

	it("keeps a picked file's draft when a refresh crosses the many-file threshold", async (test) => {
		let files = ONE_FILE;
		page = await opened(
			stackOf([COMMIT]),
			() => files,
			() => PATCH,
		);
		test.mock.method(window, "IntersectionObserver", VisibleSection);
		page.render(<ChangesPane {...PROPS} />);
		await page.screen.findByText("first");
		await page.user.click(document.querySelector('[data-vcs-tree-file="a.txt"]')!);
		await page.user.click(document.querySelector('[data-vcs-line="new:1"]')!);
		await page.user.keyboard("keep");
		files = {
			...NO_FILES,
			files: [...ONE_FILE.files, ...Array.from({ length: 100 }, (_, index) => file(`gen/${index}.txt`))],
		};
		await page.user.click(document.querySelector("[data-vcs-refresh]")!);
		await page.screen.findByText("99.txt");
		assert.equal(document.querySelector("textarea")?.value, "keep");
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLButtonElement>("[data-vcs-comment-save]")?.disabled, false),
		);
	});

	it("keeps the original span through a delayed All lines read and the large diff gate", async (test) => {
		const full = Promise.withResolvers<FilePatch>();
		const text = "@@ -1 +1,2 @@\n-old\n+first\n+last\n";
		page = await opened(
			stackOf([COMMIT]),
			() => ONE_FILE,
			(whole) => (whole ? full.promise : { text, cut: false }),
		);
		test.mock.method(window, "IntersectionObserver", VisibleSection);
		await startNote();
		await page.user.keyboard("{Shift>}");
		await page.user.click(document.querySelector('[data-vcs-line="new:2"]')!);
		await page.user.keyboard("{/Shift}");
		try {
			await page.user.click(document.querySelector("[data-vcs-whole]")!);
			await save();
			assert.deepEqual(saves(), []);
		} finally {
			full.resolve({ text: `${text} ${"x".repeat(256 * 1024)}`, cut: false });
		}
		await page.user.click(await page.screen.findByRole("button", { name: "Show diff" }));
		assert.equal(document.querySelector("textarea")?.value, "new note");
		await save();
		await waitFor(() => assert.ok(!document.querySelector("textarea")));
		assert.deepEqual(saves(), [
			{
				at: where,
				body: "new note",
				anchor: {
					path: "a.txt",
					side: "new",
					line: 1,
					endLine: 2,
					quote: ["first", "last"],
					range: { from: COMMIT.revision, to: COMMIT.revision },
				},
			},
		]);
	});

	it("keeps a note across All lines, separating it if a refresh replaces the selected text", async (test) => {
		let changed = false;
		page = await opened(
			stackOf([COMMIT]),
			() => ONE_FILE,
			(full) => ({
				text: changed
					? "@@ -1 +1 @@\n-old\n+second\n"
					: full
						? "@@ -1,2 +1,2 @@\n-old\n+first\n context\n"
						: PATCH.text,
				cut: false,
			}),
		);
		test.mock.method(window, "IntersectionObserver", VisibleSection);
		await startNote();
		await page.user.click(document.querySelector("[data-vcs-whole]")!);
		await page.screen.findByText("context");
		assert.equal(document.querySelector("textarea")?.value, "new note");
		changed = true;
		await page.user.click(document.querySelector("[data-vcs-refresh]")!);
		await page.screen.findByText("second");
		assert.ok(!document.querySelector("[data-selected]"));
		assert.equal(document.querySelector("textarea")?.value, "new note");
		assert.ok(page.screen.getByText("first"));
		await save();
		assert.deepEqual(saves(), []);
		await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
		assert.ok(!document.querySelector("textarea"));
	});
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

	it("keeps All lines hidden for a mode change through collapse and Viewed, but rechecks on refresh", async (test) => {
		let modeOnly = true;
		page = await opened(
			stackOf([COMMIT]),
			() => ({ files: [{ ...file("a.txt", 0), status: "modified" }], folders: [], cut: false }),
			() => ({ text: modeOnly ? "old mode 100644\nnew mode 100755\n" : "@@ -1 +1 @@\n-old\n+new\n", cut: false }),
		);
		test.mock.method(window, "IntersectionObserver", VisibleSection);
		page.render(<ChangesPane {...PROPS} />);
		await page.screen.findByText("The text didn't change, only the mode or name.");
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
		await page.screen.findByText("This diff is too large to show in full. It ends here.");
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

	it("keeps a single pick on refresh with new metadata and reopens the picker if it disappears", async () => {
		const many = Array.from({ length: 101 }, (_, index) => file(`gen/${index}.txt`));
		let selected = file("extra.txt");
		page = await opened(stackOf([COMMIT]), () => ({ ...NO_FILES, files: [...many, selected] }));
		page.render(<ChangesPane {...PROPS} />);
		await page.screen.findByText("extra.txt");
		await page.user.click(document.querySelector('[data-vcs-tree-file="extra.txt"]')!);
		assert.deepEqual(sections(), ["extra.txt"]);
		selected = { ...file("extra.txt", 8), status: "renamed", previous: "before.txt" };
		await page.user.click(document.querySelector("[data-vcs-refresh]")!);
		await waitFor(() =>
			assert.match(document.querySelector('[data-vcs-tree-file="extra.txt"]')?.textContent ?? "", /\+8$/),
		);
		assert.deepEqual(sections(), ["extra.txt"]);
		assert.match(document.querySelector("[data-vcs-file]")!.textContent, /before.txt/);
		selected = file("other.txt");
		await page.user.click(document.querySelector("[data-vcs-refresh]")!);
		await page.screen.findByText("other.txt");
		assert.deepEqual(sections(), []);
		assert.equal(document.querySelector("[data-vcs-navigator]")?.getAttribute("aria-expanded"), "true");
	});

	it("refreshes the file picked inside a lazy folder even after closing the folder", async () => {
		let lines = 1;
		page = await opened(stackOf([COMMIT]), (folder) =>
			folder === undefined
				? { ...NO_FILES, files: [file("x", lines)], folders: [{ path: "out", files: 100 }] }
				: { ...NO_FILES, files: [file("out/a.txt", lines)] },
		);
		page.render(<ChangesPane {...PROPS} />);
		await waitFor(() => assert.deepEqual(sections(), ["x"]));
		const row = document.querySelector("[data-vcs-tree-folder=out]")!;
		await page.user.click(row);
		await page.user.click(await page.screen.findByText("a.txt"));
		await page.user.click(row);
		lines = 9;
		await page.user.click(document.querySelector("[data-vcs-refresh]")!);
		await waitFor(() => assert.match(document.querySelector('[data-vcs-tree-file="x"]')?.textContent ?? "", /\+9$/));
		assert.deepEqual(sections(), ["out/a.txt"]);
		await waitFor(() => assert.match(document.querySelector("[data-vcs-file]")?.textContent ?? "", /\+9/));
	});

	it("keeps the refreshed root usable when reading the picked file's folder fails", async () => {
		let failed = false;
		let failures = 0;
		page = await opened(stackOf([COMMIT]), (folder) => {
			if (!folder)
				return { ...NO_FILES, files: [file("x", failed ? 2 : 1)], folders: [{ path: "out", files: 100 }] };
			if (failed) {
				failures++;
				throw new Error("folder unavailable");
			}
			return { ...NO_FILES, files: [file("out/a.txt")] };
		});
		page.render(<ChangesPane {...PROPS} />);
		await waitFor(() => assert.deepEqual(sections(), ["x"]));
		await page.user.click(document.querySelector("[data-vcs-tree-folder=out]")!);
		await page.user.click(await page.screen.findByText("a.txt"));
		assert.deepEqual(sections(), ["out/a.txt"]);
		failed = true;
		await page.user.click(document.querySelector("[data-vcs-refresh]")!);
		await page.screen.findByText(/folder unavailable/);
		assert.deepEqual(sections(), ["x"]);
		assert.match(document.querySelector('[data-vcs-tree-file="x"]')?.textContent ?? "", /\+2$/);
		assert.equal(failures, 1);
		failed = false;
		const row = document.querySelector("[data-vcs-tree-folder=out]")!;
		await page.user.click(row);
		await page.user.click(row);
		assert.ok(!page.screen.queryByText(/folder unavailable/));
		await page.screen.findByText("a.txt");
	});

	it("keeps a lazy sibling's rows visible but read-only until their own refresh finishes", async () => {
		const next = Promise.withResolvers<ChangedFiles>();
		let refreshing = false;
		let nested = 0;
		page = await opened(stackOf([COMMIT]), (folder) => {
			if (!folder)
				return { ...NO_FILES, files: [file("x", refreshing ? 2 : 1)], folders: [{ path: "out", files: 101 }] };
			if (folder === "out")
				return refreshing
					? next.promise
					: { ...NO_FILES, files: [file("out/a.txt")], folders: [{ path: "out/sub", files: 100 }] };
			nested++;
			return NO_FILES;
		});
		page.render(<ChangesPane {...PROPS} />);
		await waitFor(() => assert.deepEqual(sections(), ["x"]));
		await page.user.click(document.querySelector("[data-vcs-tree-folder=out]")!);
		await page.screen.findByText("a.txt");
		const child = () => document.querySelector<HTMLButtonElement>('[data-vcs-tree-file="out/a.txt"]');
		const button = child()!;
		try {
			refreshing = true;
			await page.user.click(document.querySelector("[data-vcs-refresh]")!);
			await waitFor(() =>
				assert.match(document.querySelector('[data-vcs-tree-file="x"]')?.textContent ?? "", /\+2$/),
			);
			assert.ok(child() === button, "same lazy row while loading");
			assert.ok(button.closest('[aria-disabled="true"]'));
			await page.user.click(button);
			await page.user.click(document.querySelector('[data-vcs-tree-folder="out/sub"]')!);
			assert.deepEqual(sections(), ["x"]);
			assert.equal(nested, 0);
		} finally {
			next.resolve({ ...NO_FILES, files: [file("out/a.txt", 3)] });
		}
		await waitFor(() => assert.match(child()?.textContent ?? "", /\+3$/));
		await page.user.click(child()!);
		assert.deepEqual(sections(), ["out/a.txt"]);
	});

	it("does not pick the same path in a different revision", async () => {
		const many = Array.from({ length: 101 }, (_, index) => file(`gen/${index}.txt`));
		let lines = 1;
		page = await opened(stackOf([OTHER, COMMIT]), () => ({
			...NO_FILES,
			files: [...many, file("extra.txt", lines)],
		}));
		page.render(<ChangesPane {...PROPS} />);
		await page.user.click(await page.screen.findByText("extra.txt"));
		assert.deepEqual(sections(), ["extra.txt"]);
		lines = 2;
		await page.user.click(document.querySelector('[data-vcs-revision="abc123"]')!);
		await waitFor(() =>
			assert.match(document.querySelector('[data-vcs-tree-file="extra.txt"]')?.textContent ?? "", /\+2$/),
		);
		assert.deepEqual(sections(), []);
		assert.equal(document.querySelector("[data-vcs-navigator]")?.getAttribute("aria-expanded"), "true");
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
