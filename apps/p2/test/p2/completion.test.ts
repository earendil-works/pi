// `@` and Tab file completion (p2-tui-port.md sections 8.2-8.4): the shared text helpers (copies of pi-tui's), the
// TUI provider over a FileIndex, the editor integration, and the index's bounds on a large directory (P7a, P7b).

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT_CONVERSATION_ID } from "@earendil-works/pi-durable";
import { BACKGROUND_CONTEXT, whenLive } from "@p2/app/v1";
import { Chat } from "../../plugins/chat/contract.ts";
import chatTui from "../../plugins/chat/tui.ts";
import { Drafts } from "../../plugins/drafts/contract.ts";
import { SESSIONS_OWNER, Sessions } from "../../plugins/sessions/contract.ts";
import {
	applyFileCompletion,
	atItems,
	endTriggerSession,
	extractAtPrefix,
	extractPathPrefix,
	openTriggerSession,
	outOfScope,
	pathItems,
	settleTriggerSession,
} from "../../src/runtime/completion.ts";
import { FileIndex } from "../../src/runtime/file-index.ts";
import { FileCompletionProvider, type FileSource, OUT_OF_SCOPE_HINT } from "../../src/tui/completion.ts";
import { tuiCoreFacet } from "../../src/tui/core-commands.ts";
import { holdWith, poll, searched, startFixture } from "./helpers.ts";
import { SESSION, type Stub, sessionsStub, topology } from "./tui-fixture.ts";

/** A stand-in for the search: the files whose path holds `query`. */
const matching = (paths: string[], query: string) =>
	paths.filter((path) => path.toLowerCase().includes(query.toLowerCase())).map((path) => ({ path, dir: false }));

test("prefix extraction, quoting and insertion follow pi-tui", () => {
	assert.equal(extractAtPrefix("look at @src/ma"), "@src/ma");
	assert.equal(extractAtPrefix('see @"my fi'), '@"my fi');
	assert.equal(extractAtPrefix("mail me@example"), null, "not at a token start");
	assert.equal(extractAtPrefix("(@src"), "@src", "opening wrappers are stripped");
	assert.equal(extractPathPrefix("edit src/ma"), "src/ma");
	assert.equal(extractPathPrefix("hello"), null);
	assert.equal(extractPathPrefix("hello", true), "hello", "forced Tab takes any token");
	for (const prefix of ["/etc", "~", "~/x", "..", "../x"]) assert(outOfScope(prefix), prefix);
	assert(!outOfScope("src") && !outOfScope(".env") && !outOfScope("./src"));
	assert.deepEqual(atItems([{ path: "my dir/a b.ts", dir: false }], { isQuotedPrefix: false }), [
		{ value: '@"my dir/a b.ts"', label: "a b.ts", description: "my dir/a b.ts", trigger: "@" },
	]);
	assert.deepEqual(
		pathItems(
			[
				{ name: "main.ts", dir: false },
				{ name: "maps", dir: true },
				{ name: "other.ts", dir: false },
			],
			"src/ma",
			{ isAtPrefix: false, isQuotedPrefix: false },
		),
		[
			{ value: "src/maps/", label: "maps/" },
			{ value: "src/main.ts", label: "main.ts" },
		],
	);
	// Files after `@` get a trailing space; directories none (completion continues).
	assert.deepEqual(applyFileCompletion("see @sr now", 7, { value: "@src/a.ts", label: "a.ts" }, "@sr"), {
		line: "see @src/a.ts  now",
		cursorCol: 14,
	});
	assert.deepEqual(applyFileCompletion("@sr", 3, { value: "@src/", label: "src/" }, "@sr"), {
		line: "@src/",
		cursorCol: 5,
	});
});

// pi #12758: models copy a leading `@` into tool paths, so an applied item's trigger goes when its session ends.
test("an applied item's trigger stays while completion continues in its token, and goes when that ends", () => {
	const directory = { value: "@src/", label: "src/", trigger: "@" };
	const applied = applyFileCompletion("see @sr", 7, directory, "@sr");
	const session = openTriggerSession(applied.line, 4, directory);
	assert.deepEqual(session, { trigger: "@", at: 4, before: "see ", inserted: "src/" });
	// The caret is still in the token: the `@` stays, so completion continues inside the directory.
	assert.deepEqual(settleTriggerSession("see @src/ma", 11, session), { text: "see @src/ma", cursor: 11, session });
	// The caret left the token (a space, a move before it): the `@` goes.
	assert.deepEqual(settleTriggerSession("see @src/ ", 10, session), {
		text: "see src/ ",
		cursor: 9,
		session: undefined,
	});
	assert.deepEqual(settleTriggerSession("see @src/", 2, session), { text: "see src/", cursor: 2, session: undefined });
	// Escape, blur and send end it wherever the caret is.
	assert.deepEqual(endTriggerSession("see @src/ma", 11, session), {
		text: "see src/ma",
		cursor: 10,
		session: undefined,
	});
	// The accepted text is gone (backspaced into a search of the user's own): forgotten, the `@` stays.
	assert.deepEqual(settleTriggerSession("see @sr", 7, session), { text: "see @sr", cursor: 7, session: undefined });
	// A file ends with a space: its session ends at once. An `@` that is part of the name stays.
	const file = { value: "@@types/a.d.ts", label: "a.d.ts", trigger: "@" };
	const typed = applyFileCompletion("@@types/a", 9, file, "@@types/a");
	assert.equal(
		settleTriggerSession(typed.line, typed.cursorCol, openTriggerSession(typed.line, 0, file)).text,
		"@types/a.d.ts ",
	);
	// An item without a trigger (chat mode's `@pi`) opens none.
	assert.equal(openTriggerSession("ask @pi ", 4, { value: "@pi", label: "@pi" }), undefined);
});

test("the TUI provider: @ asks the index, Tab lists the directory, / goes to commands, outside the cwd hints", async () => {
	const calls: string[] = [];
	const hints: string[] = [];
	const files: FileSource = {
		complete: async ({ query }) => {
			calls.push(`complete:${query}`);
			return { items: matching(["src/app.ts", "src/main.ts", "README.md"], query), truncated: true, complete: true };
		},
		list: async ({ path }) => {
			calls.push(`list:${path}`);
			return { entries: [{ name: "app.ts", dir: false }], truncated: false };
		},
	};
	const slash = {
		getSuggestions: async () => ({ items: [{ value: "model", label: "model" }], prefix: "/mo" }),
		applyCompletion: (lines: string[]) => ({ lines: [`${lines[0]}!`], cursorLine: 0, cursorCol: 0 }),
	};
	const provider = new FileCompletionProvider(
		slash,
		() => files,
		(text) => hints.push(text),
	);
	const signal = new AbortController().signal;
	const at = await provider.getSuggestions(["fix @app"], 0, 8, { signal });
	assert.deepEqual(at?.items[0], { value: "@src/app.ts", label: "app.ts", description: "src/app.ts", trigger: "@" });
	assert.equal(at?.prefix, "@app");
	assert(
		hints.some((hint) => /partial/.test(hint)),
		"a truncated index is surfaced",
	);
	const applied = provider.applyCompletion(["fix @app"], 0, 8, at!.items[0]!, "@app");
	assert.deepEqual(applied, { lines: ["fix @src/app.ts "], cursorLine: 0, cursorCol: 16 });
	const tab = await provider.getSuggestions(["open src/a"], 0, 10, { signal, force: true });
	assert.deepEqual(tab, { items: [{ value: "src/app.ts", label: "app.ts" }], prefix: "src/a" });
	assert.deepEqual(await provider.getSuggestions(["/mo"], 0, 3, { signal }), {
		items: [{ value: "model", label: "model" }],
		prefix: "/mo",
	});
	assert.deepEqual(provider.applyCompletion(["/mo"], 0, 3, { value: "model", label: "model" }, "/mo").lines, ["/mo!"]);
	assert.equal(await provider.getSuggestions(["see @~/x"], 0, 8, { signal }), null);
	assert.equal(await provider.getSuggestions(["cat ../x"], 0, 8, { signal, force: true }), null);
	assert.equal(hints.filter((hint) => hint === OUT_OF_SCOPE_HINT).length, 2);
	assert(!provider.shouldTriggerFileCompletion(["/mod"], 0, 4));
	assert(provider.shouldTriggerFileCompletion(["/model src"], 0, 10));
	assert.deepEqual(calls, ["complete:app", "list:src"]);
});

test("in the chat editor, @ completes from the session's FileIndex and inserts the path", async (t) => {
	const view = { conversation: { id: ROOT_CONVERSATION_ID }, entries: [], docs: {} };
	const worker: Stub[] = [
		[
			Chat,
			(_input, _principal, self) => ({
				view: self.state(view as never),
				model: self.state(null),
				liveShell: self.state(null),
				stats: self.state(null),
				entries: () => ({ items: [], more: false }),
				send: () => ({ submissionId: 1 }),
				stop: () => ({ restored: [] }),
				dequeue: () => ({ text: null }),
				configure: () => {},
				compact: () => ({ taskId: 1 }),
				abortCompaction: () => ({ aborted: 0 }),
				reset: () => {},
				shell: () => ({ shellId: "shell-1" }),
				abortShell: () => ({ aborted: false }),
				dequeueOwn: () => ({ restored: [], skipped: 0 }),
			}),
			["participant"],
		],
		[
			Drafts,
			(_input, _principal, self) => ({
				drafts: self.state([]),
				claim: () => ({ texts: [] }),
			}),
		],
		[
			FileIndex,
			(_input, _principal, self) => ({
				changes: self.state(0),
				complete: ({ query }: { query: string }) => ({
					items: matching(["src/parser.ts", "docs/guide.md"], query),
					truncated: false,
					complete: true,
				}),
				list: () => ({ entries: [], truncated: false }),
			}),
		],
	];
	const { runtime, screen, send } = await topology(t, {
		server: [sessionsStub(SESSION)],
		worker,
		facets: [tuiCoreFacet, chatTui],
	});
	runtime.navigate("chat", "s");
	await poll(async () => !(await screen()).includes("Connecting conversation"));
	for (const char of "fix @pars") send(char);
	await poll(async () => (await screen()).includes("src/parser.ts"));
	send("\t");
	await poll(() => runtime.drafts.get("s#1") === "fix src/parser.ts ");
});

test(
	"the search answers while it walks a large directory, and below a folder it names",
	{ timeout: 120_000 },
	async (t) => {
		const fixture = await startFixture();
		t.after(() => fixture.close());
		for (let index = 0; index < 20_000; index++) {
			const dir = join(fixture.workspace, `d${index}`);
			mkdirSync(dir);
			if (index % 500 === 0) writeFileSync(join(dir, `file${index}.ts`), "");
		}
		const owner = fixture.browser();
		const session = (
			await (
				await holdWith(owner, Sessions, {}, ...SESSIONS_OWNER)
			).create({ cwd: fixture.workspace }, BACKGROUND_CONTEXT)
		).id;
		const index = owner.hold(FileIndex, { session, conversation: 1 }, BACKGROUND_CONTEXT);
		await whenLive(index);
		const first = await index.complete({ query: "file", limit: 100 }, BACKGROUND_CONTEXT);
		assert(first.items.every((item) => item.path.includes("file")));
		const done = await searched(index, { query: "file", limit: 100 }, BACKGROUND_CONTEXT);
		assert.equal(done.truncated, false);
		assert.equal(done.items.length, 40);
		// Files named like the query, the cheapest (shallowest, then first path) first.
		assert.deepEqual(done.items[0], { path: "d0/file0.ts", dir: false, marks: [3, 4, 5, 6] });
		assert.deepEqual((await index.complete({ query: "d500/", limit: 5 }, BACKGROUND_CONTEXT)).items, [
			{ path: "d500/file500.ts", dir: false, marks: [0, 1, 2, 3, 4] },
		]);
	},
);
