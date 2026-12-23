// The Changes pane in Chromium, reading the branch of a session in a real git repository. A clean working copy at
// its base asks for no files; with both commits and uncommitted changes the latter show first. A new folder loads on
// demand. Many files or lines wait for a pick before showing a diff. Refresh keeps the picked file by path. Comment
// forms follow their lines and threads through refresh and layout changes, and never save against a stale patch.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { Machine, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { present, worldPage } from "../../../test/world-page.tsx";
import { ChangesPane } from "../changes-pane.tsx";
import { type CommentId, Vcs } from "../contract.ts";
import { change, changeMode, commit, type Files, repository } from "./repository.node.ts";

const NOTHING = "Nothing changed in this range.";

/** A branch on main and the session working there. The pane reads the repository through the server's git backend. */
async function opened({
	base = {},
	commits = [],
	working,
	thread,
}: {
	base?: Files;
	commits?: Files[];
	working?: Files | "mode";
	thread?: "comment" | "reply";
} = {}) {
	const { page, where, session, revisions } = await worldPage(
		{ as: "owner", builtIns: ["things", "preferences", "mentions", "transcript", "sessions", "harness", "vcs"] },
		async ({ pi, team, things, place }) => {
			const folder = await repository(base);
			const revisions: string[] = [];
			for (const files of commits) revisions.push(await commit(files));
			if (working === "mode") await changeMode();
			else if (working) await change(working);
			const device = (await things.placesIn(pi)).find((row) => row.kind === ThisDevice.name)!.thing;
			const where = { machine: ids.thing(device, Machine), folder };
			const session = sessionOf(
				await place("Review", team, SessionWorkspace, { location: { kind: "folder", location: where } }),
			);
			return { where, session, revisions };
		},
	);
	let comment: CommentId | undefined;
	let reply: CommentId | undefined;
	if (thread) {
		const review = await page.host.get(Vcs, { session }, context);
		const revision = revisions[0]!;
		const anchor = {
			path: "a.txt",
			side: "new" as const,
			line: 1,
			endLine: 1,
			quote: ["first"],
			range: { from: revision, to: revision },
		};
		comment = (await review.comment({ at: where, anchor, body: "original" }, context)).comment;
		if (thread === "reply") reply = (await review.reply({ comment, body: "original" }, context)).comment;
	}
	// Only calls from the pane count, not the setup's own comment and reply.
	const before = page.calls.log.length;
	const calls = () => page.calls.log.slice(before).filter(({ contract }) => contract === Vcs.name);
	const asks = (method: string) =>
		calls()
			.filter((call) => call.method === method)
			.map((call) => call.args[0]);
	const lastRange = () => asks("files").at(-1);
	const saves = () => asks("comment");
	const save = async () => page.user.click(await present("[data-vcs-comment-save]"));
	page.render(
		<div style={{ display: "flex", height: "100dvh" }}>
			<ChangesPane
				session={session}
				conversation={ROOT_CONVERSATION}
				route={{ value: undefined, inner: [], go: () => {}, replace: () => {} }}
			/>
		</div>,
	);
	return { page, where, revisions, calls, asks, lastRange, saves, save, comment, reply };
}

describe("the range shown", () => {
	/** Waits until the pane's notes read `text`. */
	const notes = (text: string) =>
		waitFor(() => assert.equal(document.querySelector("[data-vcs-pane]")?.textContent?.includes(text), true));

	it("says nothing changed for a stack with no revisions, asking for no files", async () => {
		const { page, asks } = await opened();

		await notes(NOTHING);
		await page.loaded();
		assert.equal(document.body.textContent?.includes("Loading…"), false);
		assert.deepEqual(asks("files"), []);
	});

	it("switches between the named diff layouts and cannot turn the selected one off", async () => {
		const { page } = await opened({ commits: [{}] });

		const unified = await page.screen.findByRole("button", { name: "Unified", pressed: true });
		const split = page.screen.getByRole("button", { name: "Split", pressed: false });
		for (const selected of [split, split, unified]) {
			await page.user.click(selected);
			assert.equal(split.getAttribute("aria-pressed"), String(selected === split));
			assert.equal(unified.getAttribute("aria-pressed"), String(selected === unified));
		}
	});

	it("asks for the files of a stack's range", async () => {
		const {
			asks,
			where,
			revisions: [revision],
		} = await opened({ commits: [{}] });

		await notes(NOTHING);
		// StrictMode replays the mount, so the first ask may be made and dropped: every ask is for the one range.
		const requested = asks("files");
		assert.notEqual(requested.length, 0);
		for (const ask of requested) assert.deepEqual(ask, { at: where, range: { from: revision, to: revision } });
	});

	it("opens on the uncommitted changes of a branch with commits, and shows the branch on a switch", async () => {
		const {
			page,
			where,
			revisions: [older, newer],
			lastRange,
		} = await opened({ commits: [{ "a.txt": 1 }, { "a.txt": 2 }], working: { "a.txt": 3 } });

		await page.screen.findByRole("button", { name: "Uncommitted", pressed: true });
		await waitFor(() => assert.deepEqual(lastRange(), { at: where, range: { from: "working", to: "working" } }));
		await page.loaded();
		assert.ok(document.querySelector("[data-vcs-revision]") === null);
		await page.user.click(page.screen.getByRole("button", { name: "Branch" }));
		await waitFor(() => assert.deepEqual(lastRange(), { at: where, range: { from: older, to: "working" } }));
		assert.deepEqual(
			[...document.querySelectorAll("[data-vcs-revision]")].map((row) => row.getAttribute("data-vcs-revision")),
			[newer, older],
		);
	});

	it("has no switch without both uncommitted changes and commits", async () => {
		const { page, lastRange, where } = await opened({ working: { "a.txt": 1 } });

		await waitFor(() => assert.deepEqual(lastRange(), { at: where, range: { from: "working", to: "working" } }));
		await page.loaded();
		assert.ok(document.querySelector("[data-vcs-scope]") === null);
	});

	it("lists the newest commits and the rest on a click", async () => {
		const { page } = await opened({ commits: Array.from({ length: 7 }, (_, i) => ({ "a.txt": i + 1 })) });

		const rows = () => document.querySelectorAll("[data-vcs-revision]").length;
		await waitFor(() => assert.equal(rows(), 5));
		await page.user.click(page.screen.getByRole("button", { name: "Show all 7 commits" }));
		assert.equal(rows(), 7);
		assert.ok(document.querySelector("[data-vcs-all-commits]") === null);
	});
});

/** Press even over a disabled or inert control. A normal page click requires the target to take the press. */
async function pressAt(page: ComponentPage, selector: string) {
	const target = await present(selector);
	target.scrollIntoView({ block: "nearest" });
	await page.user.mouse.move(target);
	await page.user.mouse.down();
	await page.user.mouse.up();
}

/** A file modified by the branch's first commit. */
const base = { "a.txt": "old\n" };
const first = { "a.txt": "first\n" };

/** Changes beside the file in an existing folder: not a single new folder in the tree. */
function many(count = 101) {
	return Object.fromEntries(Array.from({ length: count }, (_, i) => [`gen/${i}.txt`, 1]));
}

describe("inline drafts", () => {
	async function startNote(page: ComponentPage) {
		await page.screen.findByText("first");
		await page.user.click(await present('[data-vcs-line="new:1"]'));
		assert.ok(document.activeElement === document.querySelector("[data-vcs-comment-text]"));
		await page.user.keyboard("new note");
	}

	it("cannot save old lines against the next revision during either read or after it arrives", async () => {
		const {
			page,
			where,
			revisions: [older, newer],
			saves,
			save,
		} = await opened({ base, commits: [first, { "a.txt": "second\n" }] });
		// Start on the older commit, rather than the whole branch, so the two real revisions have different text.
		await page.screen.findByText("second");
		await page.user.click(await present(`[data-vcs-revision="${older}"]`));
		await startNote(page);
		const files = page.calls.hold(Vcs, "files");
		const patch = page.calls.hold(Vcs, "patch");
		try {
			await page.user.click(await present(`[data-vcs-revision="${newer}"]`));
			await waitFor(() => assert.ok(document.querySelector("[data-vcs-file-list][data-stale]")));
			const oldNote = document.querySelector("textarea")!;
			assert.ok(oldNote.closest("[inert]"), "the previous file list cannot take edits");
			await pressAt(page, "[data-vcs-comment-save]");
			await files.made;
			files.release();
			await waitFor(() => assert.ok(document.querySelector("[data-vcs-file-list]:not([data-stale])")));
			await patch.made;
			assert.ok(oldNote.isConnected && oldNote.closest("[inert]"), "the previous patch cannot take edits");
			await pressAt(page, '[data-vcs-line="old:1"]');
			await pressAt(page, "[data-vcs-comment-save]");
			assert.deepEqual(saves(), []);
			assert.equal(document.querySelector("textarea")?.value, "new note");
		} finally {
			files.release();
			patch.release();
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
						range: { from: newer, to: newer },
					},
				},
			]),
		);
	});

	for (const form of ["note", "reply"] as const) {
		it(`keeps typing in a ${form} through a background refresh without reclaiming focus`, async (test) => {
			const { page } = await opened({ base, commits: [first], thread: "comment" });
			await page.screen.findByText("first");
			await present("[data-vcs-edit]");
			const files = page.calls.hold(Vcs, "files");
			const patch = page.calls.hold(Vcs, "patch");
			await page.user.click(
				document.querySelector(form === "note" ? '[data-vcs-line="new:1"]' : "[data-vcs-reply]")!,
			);
			await page.user.keyboard("new text");
			const editor = document.querySelector("textarea")!;
			editor.setSelectionRange(0, 3);
			const button = document.querySelector<HTMLButtonElement>("[data-vcs-comment-save]")!;
			const refresh = document.querySelector<HTMLButtonElement>("[data-vcs-refresh]")!;
			const edit = document.querySelector<HTMLButtonElement>("[data-vcs-edit]")!;
			// Exercise the native disabled-button fallback on browsers that also support CSS interactivity.
			const supports = window.CSS.supports.bind(window.CSS);
			test.mock.method(window.CSS, "supports", (key: string, value?: string) =>
				value === undefined ? key !== "interactivity: inert" && supports(key) : supports(key, value),
			);
			const line = document.querySelector<HTMLButtonElement>('[data-vcs-line="old:1"]')!;

			try {
				// Unlike a pointer click, a background refresh doesn't move focus to Refresh.
				refresh.click();
				await waitFor(() => assert.ok(document.querySelector("[data-vcs-file-list][data-stale]")));
				// Browsers blur a field when its ancestor becomes inert.
				assert.ok(!editor.closest("[inert]"));
				assert.ok(button.disabled && edit.disabled);
				assert.ok(line.disabled);
				assert.ok(document.activeElement === editor);
				await page.user.keyboard("more");
				assert.equal(editor.value, "more text");
				await files.made;
				files.release();
				await patch.made;
				await waitFor(() => assert.ok(document.querySelector("[data-vcs-file-list]:not([data-stale])")));
				assert.ok(!editor.closest("[inert]"));
				assert.ok(button.disabled && edit.disabled);
				assert.ok(line.disabled);
				assert.ok(document.activeElement === editor);
				await page.user.keyboard("!");
				assert.equal(editor.value, "more! text");
				if (form === "reply") refresh.focus();
			} finally {
				files.release();
				patch.release();
			}
			await waitFor(() => assert.equal(button.disabled, false));
			assert.equal(line.disabled, false);
			assert.ok(document.activeElement === (form === "reply" ? refresh : editor));
			assert.equal(editor.selectionStart, 5);
			assert.equal(editor.selectionEnd, 5);
		});
	}

	it("keeps independent new, reply and edit forms through both layouts until cancelled or saved", async () => {
		const { page, save, saves, calls, comment } = await opened({ base, commits: [first], thread: "comment" });
		await present("[data-vcs-edit]");
		await startNote(page);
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
			calls()
				.filter((call) => call.method === "edit" || call.method === "reply")
				.map((call) => call.args[0]),
			[
				{ comment, body: "original edited" },
				{ comment, body: "answer" },
			],
		);
	});

	for (const form of ["reply", "edit", "edit reply"] as const) {
		it(`a late ${form} save cannot close a new opening`, async () => {
			const { page, calls, comment, reply, save } = await opened({ base, commits: [first], thread: "reply" });
			await page.screen.findByText("first");
			await present("[data-vcs-thread] article [data-vcs-edit]");
			const method = form === "reply" ? "reply" : "edit";
			const saving = page.calls.hold(Vcs, method);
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
				await saving.made;
				await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
				await page.user.click(document.querySelector('[data-vcs-layout="split"]')!);
				await open();
				await page.user.clear(document.querySelector("textarea")!);
				await page.user.keyboard("subsequent");
				disabled = document.querySelector<HTMLButtonElement>("[data-vcs-comment-save]")?.disabled;
			} finally {
				saving.release();
			}
			await page.loaded();
			await page.user.click(document.querySelector('[data-vcs-layout="unified"]')!);
			assert.equal(document.querySelector("textarea")?.value, "subsequent");
			assert.equal(disabled, false);
			await save();
			await waitFor(() => assert.ok(!document.querySelector("textarea")));

			const target = form === "edit reply" ? reply : comment;
			assert.deepEqual(
				calls()
					.filter((call) => call.method === method)
					.map((call) => call.args[0]),
				[
					{ comment: target, body: form === "reply" ? "earlier" : "originalearlier" },
					{ comment: target, body: "subsequent" },
				],
			);
		});
	}

	it("keeps a picked file's draft when a refresh crosses the many-file threshold", async () => {
		const { page } = await opened({ base: { ...base, "gen/keep": 1 }, working: first });
		await page.screen.findByText("first");
		await page.user.click(document.querySelector('[data-vcs-tree-file="a.txt"]')!);
		await page.user.click(document.querySelector('[data-vcs-line="new:1"]')!);
		await page.user.keyboard("keep");
		await change(many(100));
		await page.user.click(document.querySelector("[data-vcs-refresh]")!);
		await page.screen.findByText("99.txt");
		assert.equal(document.querySelector("textarea")?.value, "keep");
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLButtonElement>("[data-vcs-comment-save]")?.disabled, false),
		);
	});

	it("keeps the original span through a delayed All lines read and the large diff gate", async () => {
		// Just outside git's three lines of context: a large line, read only on All lines.
		const tail = `a\nb\nc\n${"x".repeat(256 * 1024)}\n`;
		const {
			page,
			where,
			save,
			saves,
			revisions: [revision],
		} = await opened({ base: { "a.txt": `old\n${tail}` }, commits: [{ "a.txt": `first\nlast\n${tail}` }] });
		await startNote(page);
		const full = page.calls.hold(Vcs, "patch");
		await page.user.keyboard("{Shift>}");
		try {
			await page.user.click(await present('[data-vcs-line="new:2"]'));
		} finally {
			await page.user.keyboard("{/Shift}");
		}
		try {
			await page.user.click(document.querySelector("[data-vcs-whole]")!);
			await full.made;
			await pressAt(page, "[data-vcs-comment-save]");
			assert.deepEqual(saves(), []);
		} finally {
			full.release();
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
					range: { from: revision, to: revision },
				},
			},
		]);
	});

	it("keeps a note across All lines, separating it if a refresh replaces the selected text", async () => {
		const tail = "a\nb\nc\ncontext\n";
		const { page, saves } = await opened({
			base: { "a.txt": `old\n${tail}` },
			working: { "a.txt": `first\n${tail}` },
		});
		await startNote(page);
		await page.user.click(document.querySelector("[data-vcs-whole]")!);
		await page.screen.findByText("context");
		assert.equal(document.querySelector("textarea")?.value, "new note");
		await change({ "a.txt": `second\n${tail}` });
		await page.user.click(document.querySelector("[data-vcs-refresh]")!);
		await page.screen.findByText("second");
		assert.ok(!document.querySelector("[data-selected]"));
		assert.equal(document.querySelector("textarea")?.value, "new note");
		assert.ok(page.screen.getByText("first"));
		await pressAt(page, "[data-vcs-comment-save]");
		assert.deepEqual(saves(), []);
		await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
		assert.ok(!document.querySelector("textarea"));
	});
});

describe("All lines", () => {
	it("offers context per file, even for one-sided edits, but only Viewed for added, deleted and binary files", async () => {
		const common = "unchanged\n".repeat(12);
		const { page } = await opened({
			base: { "src/a.ts": common, "src/c.ts": `${common}deleted\n`, "removed.ts": 1, "image.png": "old\0" },
			commits: [
				{
					"src/a.ts": `${common}added\n`,
					"src/c.ts": null,
					"src/b.ts": common,
					"removed.ts": null,
					"new.ts": "added\n",
					"image.png": "new\0",
				},
			],
		});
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
	});

	it("keeps All lines hidden for a mode change through collapse and Viewed, but rechecks on refresh", async () => {
		const { page } = await opened({ base, working: "mode" });
		await page.screen.findByText("No change of the text (mode or name only).");
		await page.user.click(page.screen.getByRole("button", { name: "Collapse" }));
		assert.ok(page.screen.queryByRole("button", { name: "All lines in a.txt" }) === null);
		await page.user.click(page.screen.getByRole("button", { name: "Expand" }));
		await page.user.click(page.screen.getByRole("checkbox", { name: "Viewed" }));
		assert.ok(page.screen.queryByRole("button", { name: "All lines in a.txt" }) === null);
		await change({ "a.txt": "new\n" });
		await page.user.click(page.screen.getByRole("button", { name: "Refresh" }));
		await page.screen.findByRole("button", { name: "All lines in a.txt" });
	});

	it("requests full context and can switch back from a cut patch without saving a comment", async () => {
		// Line 1 is beyond git's three lines of context. The backend cuts off the final, overlong line.
		const before = "before\na\nb\nc\n";
		const after = `d\ne\nf\n${"x".repeat(1024 * 1024)}\n`;
		const { page, asks, saves } = await opened({
			base: { "a.txt": before + after },
			commits: [{ "a.txt": `${before}added\n${after}` }],
		});
		const toggle = await page.screen.findByRole("button", { name: "All lines in a.txt", pressed: false });
		await waitFor(() => assert.ok(document.querySelector('[data-vcs-line="new:5"]')));
		await page.user.click(toggle);
		await page.screen.findByText("This diff is too large to show whole: it ends here.");
		assert.ok(document.querySelector('[data-vcs-line="new:1"]'));
		await page.user.click(document.querySelector('[data-vcs-line="new:5"]')!);
		await page.user.type(page.screen.getByRole("textbox", { name: "Your comment" }), "draft");
		await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
		assert.ok(page.screen.queryByRole("textbox", { name: "Your comment" }) === null);
		assert.deepEqual(saves(), []);
		await page.user.click(toggle);
		await waitFor(() => assert.ok(document.querySelector('[data-vcs-line="new:1"]') === null));
		const requests = asks("patch").map((args) => (args as { full: boolean }).full);
		assert.deepEqual(requests, [false, true, false]);
		assert.equal(toggle.getAttribute("aria-pressed"), "false");
	});
});

describe("large ranges", () => {
	// A direct file and a nested new folder with 100 files. The backend returns out, then out/sub as lazy folders.
	const lazy = {
		x: 1,
		"out/a.txt": 1,
		...Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`out/sub/${i}.txt`, 1])),
	};
	const generated = { "gen/keep": 1 };
	const folderOf = (args: unknown) => (args as { folder?: string }).folder;

	/** The diff sections shown, by path. */
	const sections = () =>
		[...document.querySelectorAll("[data-vcs-file]")].map((section) => section.getAttribute("data-vcs-file"));

	/** Whether the section of `path` shows its diff: its chevron's state. */
	const expanded = (path: string) =>
		document.querySelector(`[data-vcs-file="${path}"] [aria-expanded]`)?.getAttribute("aria-expanded");

	it("lists a new folder in the file tree alone, asks for its files when it opens, and shows a picked one", async () => {
		const { page, asks } = await opened({
			commits: [
				{
					"src/a.ts": 1,
					"out/README.md": 1,
					...Object.fromEntries(Array.from({ length: 99 }, (_, i) => [`out/${i}.txt`, 1])),
				},
			],
		});
		const row = await waitFor(() => {
			const found = document.querySelector("[data-vcs-tree-folder=out]");
			assert.ok(found !== null, "the tree row is drawn");
			return found!;
		});
		assert.equal(row.getAttribute("aria-expanded"), "false");
		assert.deepEqual(sections(), ["src/a.ts"]);
		const folderAsks = () =>
			asks("files")
				.map(folderOf)
				.filter((folder) => folder !== undefined);
		assert.deepEqual(folderAsks(), []);
		await page.user.click(row);
		const inner = await waitFor(() => {
			const found = document.querySelector('[data-vcs-tree-file="out/README.md"]');
			assert.ok(found !== null, "the tree row is drawn");
			return found!;
		});
		// StrictMode may ask twice as it mounts the folder.
		assert.notEqual(folderAsks().length, 0);
		for (const path of folderAsks()) assert.equal(path, "out");
		await page.user.click(inner);
		await waitFor(() => assert.deepEqual(sections(), ["out/README.md"]));
		await page.user.click(page.screen.getByRole("button", { name: "All files" }));
		await waitFor(() => assert.deepEqual(sections(), ["src/a.ts"]));
	});

	it("shows no diffs for a range of many files until one is picked, then that one alone", async () => {
		const { page } = await opened({ base: generated, commits: [many()] });
		await page.screen.findByText("Many files changed: pick one in the file list to see its diff.");
		assert.deepEqual(sections(), []);
		await page.user.click(document.querySelector('[data-vcs-tree-file="gen/50.txt"]')!);
		await waitFor(() => assert.deepEqual(sections(), ["gen/50.txt"]));
		assert.equal(expanded("gen/50.txt"), "true");
		assert.ok(page.screen.queryByRole("button", { name: "All files" }) === null);
	});

	it("keeps a single pick on refresh with new metadata and reopens the picker if it disappears", async () => {
		// Eight new lines on a file git can still recognise by its unchanged lines.
		const original = "before\n".repeat(10);
		const { page } = await opened({
			base: { ...generated, "before.txt": original },
			working: { ...many(), "extra.txt": 1 },
		});
		await page.screen.findByText("extra.txt");
		await page.user.click(document.querySelector('[data-vcs-tree-file="extra.txt"]')!);
		assert.deepEqual(sections(), ["extra.txt"]);
		await change({ "before.txt": null, "extra.txt": original + "more\n".repeat(8) });
		await page.user.click(document.querySelector("[data-vcs-refresh]")!);
		await waitFor(() =>
			assert.match(document.querySelector('[data-vcs-tree-file="extra.txt"]')?.textContent ?? "", /\+8$/),
		);
		assert.deepEqual(sections(), ["extra.txt"]);
		assert.match(document.querySelector("[data-vcs-file]")!.textContent, /before.txt/);
		await change({ "extra.txt": null, "other.txt": 1 });
		await page.user.click(document.querySelector("[data-vcs-refresh]")!);
		await page.screen.findByText("other.txt");
		assert.deepEqual(sections(), []);
		assert.equal(document.querySelector("[data-vcs-navigator]")?.getAttribute("aria-expanded"), "true");
	});

	it("refreshes the file picked inside a lazy folder even after closing the folder", async () => {
		const { page } = await opened({ working: lazy });
		await waitFor(() => assert.deepEqual(sections(), ["x"]));
		const row = document.querySelector("[data-vcs-tree-folder=out]")!;
		await page.user.click(row);
		await page.user.click(await page.screen.findByText("a.txt"));
		await page.user.click(row);
		await change({ x: 9, "out/a.txt": 9 });
		await page.user.click(document.querySelector("[data-vcs-refresh]")!);
		await waitFor(() => assert.match(document.querySelector('[data-vcs-tree-file="x"]')?.textContent ?? "", /\+9$/));
		assert.deepEqual(sections(), ["out/a.txt"]);
		await waitFor(() => assert.match(document.querySelector("[data-vcs-file]")?.textContent ?? "", /\+9/));
	});

	it("keeps the refreshed root usable when reading the picked file's folder fails", async () => {
		const { page, asks } = await opened({ working: lazy });
		await waitFor(() => assert.deepEqual(sections(), ["x"]));
		await page.user.click(document.querySelector("[data-vcs-tree-folder=out]")!);
		await page.user.click(await page.screen.findByText("a.txt"));
		assert.deepEqual(sections(), ["out/a.txt"]);
		await change({ x: 2 });
		const reads = () => asks("files").filter((args) => folderOf(args) === "out").length;
		const before = reads();
		const root = page.calls.hold(Vcs, "files");
		page.calls.refuse(Vcs, "files", new Error("folder unavailable"));
		try {
			await page.user.click(document.querySelector("[data-vcs-refresh]")!);
			assert.equal(folderOf((await root.made).args[0]), undefined);
		} finally {
			root.release();
		}
		await page.screen.findByText(/folder unavailable/);
		assert.deepEqual(sections(), ["x"]);
		assert.match(document.querySelector('[data-vcs-tree-file="x"]')?.textContent ?? "", /\+2$/);
		assert.equal(reads() - before, 1);
		const row = document.querySelector("[data-vcs-tree-folder=out]")!;
		await page.user.click(row);
		await page.user.click(row);
		assert.ok(!page.screen.queryByText(/folder unavailable/));
		await page.screen.findByText("a.txt");
	});

	it("keeps a lazy sibling's rows visible but read-only until their own refresh finishes", async () => {
		const { page, asks } = await opened({ working: lazy });
		await waitFor(() => assert.deepEqual(sections(), ["x"]));
		await page.user.click(document.querySelector("[data-vcs-tree-folder=out]")!);
		await page.screen.findByText("a.txt");
		const child = () => document.querySelector<HTMLButtonElement>('[data-vcs-tree-file="out/a.txt"]');
		const button = child()!;
		await change({ x: 2, "out/a.txt": 3 });
		const root = page.calls.hold(Vcs, "files");
		const next = page.calls.hold(Vcs, "files");
		try {
			await page.user.click(document.querySelector("[data-vcs-refresh]")!);
			await root.made;
			root.release();
			assert.equal(folderOf((await next.made).args[0]), "out");
			await waitFor(() =>
				assert.match(document.querySelector('[data-vcs-tree-file="x"]')?.textContent ?? "", /\+2$/),
			);
			assert.ok(child() === button, "same lazy row while loading");
			assert.ok(button.closest('[aria-disabled="true"]'));
			await page.user.click(button);
			await page.user.click(document.querySelector('[data-vcs-tree-folder="out/sub"]')!);
			assert.deepEqual(sections(), ["x"]);
			assert.equal(asks("files").filter((args) => folderOf(args) === "out/sub").length, 0);
		} finally {
			next.release();
		}
		await waitFor(() => assert.match(child()?.textContent ?? "", /\+3$/));
		await page.user.click(child()!);
		assert.deepEqual(sections(), ["out/a.txt"]);
	});

	it("does not pick the same path in a different revision", async () => {
		// Both commits change many files, including extra.txt, but the pick belongs only to the first.
		const additions = many();
		const {
			page,
			revisions: [older, newer],
		} = await opened({
			base: generated,
			commits: [
				{ ...additions, "extra.txt": 1 },
				{ ...Object.fromEntries(Object.keys(additions).map((name) => [name, 2])), "extra.txt": 3 },
			],
		});
		await page.screen.findByText("extra.txt");
		await page.user.click(await present(`[data-vcs-revision="${older}"]`));
		await waitFor(() =>
			assert.match(document.querySelector('[data-vcs-tree-file="extra.txt"]')?.textContent ?? "", /\+1$/),
		);
		await page.user.click(await page.screen.findByText("extra.txt"));
		assert.deepEqual(sections(), ["extra.txt"]);

		await page.user.click(await present(`[data-vcs-revision="${newer}"]`));
		await waitFor(() =>
			assert.match(document.querySelector('[data-vcs-tree-file="extra.txt"]')?.textContent ?? "", /\+2$/),
		);
		assert.deepEqual(sections(), []);
		assert.equal(document.querySelector("[data-vcs-navigator]")?.getAttribute("aria-expanded"), "true");
	});

	it("keeps keyboard focus on a file when a refresh starts or stops abbreviating its count", async () => {
		const { page } = await opened({ working: { x: 999 } });
		const row = () => document.querySelector<HTMLButtonElement>('[data-vcs-tree-file="x"]');
		await waitFor(() => assert.match(row()?.textContent ?? "", /\+999$/));
		const button = row()!;
		button.focus();
		for (const [count, shown] of [
			[1_000, "+1K"],
			[999, "+999"],
		] as const) {
			await change({ x: count });
			// A background refresh doesn't move focus to Refresh as a pointer click would.
			page.screen.getByRole("button", { name: "Refresh" }).click();
			await waitFor(() => assert.ok(row()?.textContent.endsWith(shown)));
			assert.ok(document.activeElement === button, "the same file button keeps focus");
		}
	});

	it("shortens large line counts only in the file tree and shows the exact counts on the file button", async () => {
		const { page } = await opened({
			base: { "big.ts": "a\n".repeat(12345) },
			commits: [{ "big.ts": 1_234_567, "small.ts": 999 }],
		});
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
	});

	it("opens the diff of a file of many lines only on a click", async () => {
		const { page } = await opened({ commits: [{ "src/a.ts": 1, "src/huge.ts": 5000 }] });
		await waitFor(() => assert.equal(expanded("src/a.ts"), "true"));
		assert.equal(expanded("src/huge.ts"), "false");
		await page.user.click(await present('[data-vcs-file="src/huge.ts"] [aria-expanded]'));
		await waitFor(() => assert.equal(expanded("src/huge.ts"), "true"));
	});
});
