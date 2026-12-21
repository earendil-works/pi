// A session named from its first message, on its worker (`naming.ts`, ERNDL-1593), with the real `OwnAgent` on a test
// server the worker links to: the first input of the main conversation names a session made with a stand-in, its said
// text made a name (whitespace and control character runs one space, trimmed, 100 characters, never half a surrogate
// pair), an agent's input with a mention and a NUL too; a second input names nothing; the first input is found past
// many entries, oldest first, also when it was committed before the worker started (a crash before the naming); a
// reload of the harness while it waits fails nothing; a session named at its make is never renamed. In a browser
// (skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`): the coding start screen's first message names the session
// it makes.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type SessionId,
	until,
	uuidv7,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationKey, INPUT_ENTRY, type InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import type { MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	ROOT_CONVERSATION,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { codingWorld } from "../../../test/coding-world.ts";
import {
	FAUX,
	type HarnessWorld,
	harnessFacet,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	SETTINGS,
} from "../../../test/harness-world.ts";
import { eventually } from "../../../test/until.ts";
import { serveAgentConversation } from "../agent-conversation.ts";
import { FIRST_MESSAGE_NAME_MAX, nameFrom, serveNaming } from "../naming.ts";
import { asWorker, type SessionsServer, sessionsServer } from "./sessions.ts";

/** The sessions plugin's worker facet as far as this file tests it: the naming, and the follow it shares. */
const NAMING = {
	name: "pi.sessions",
	facet: defineFacet((host) => {
		serveAgentConversation(host);
		serveNaming(host);
	}),
};

/** No naming on the worker: an input committed while nothing names the session. */
const NO_NAMING = { name: "pi.sessions", facet: defineFacet((host) => serveAgentConversation(host)) };

const ANN: InputAuthor = { kind: "person", person: ids.person("ann"), name: "Ann" };

let s: SessionsServer;
let w: HarnessWorld | undefined;

beforeEach(async () => {
	s = await sessionsServer(context);
	FAUX.setResponses(Array.from({ length: 10 }, () => fauxAssistantMessage("ok")));
});

afterEach(async () => {
	await w?.close(context);
	w = undefined;
	await s.close();
});

/** A worker of `session` with `facet`, on `at` when given (a restart). */
function worker(session: SessionId, facet = NAMING, at?: string): Promise<HarnessWorld> {
	return harnessWorld(context, {
		session,
		server: s.n.host,
		facets: [facet],
		holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
		settings: SETTINGS,
		...(at === undefined ? {} : { at }),
	});
}

/** Sends `text` to the main conversation of `harness`, as Ann. */
function send(harness: OpenHarness, text: string): Promise<unknown> {
	return harness.submit(undefined, { text, requestId: uuidv7(), author: ANN }, context);
}

/** Waits until session `session` is named `name` in the World (held as the server). */
function named(session: SessionId, name: string): Promise<unknown> {
	return s.n.host.root(async (ctx) => {
		const ref = await ctx.get(Workspace, { workspace: session });
		return until(ref.info, (info) => info.name === name, within(`the session named ${name}`, ctx));
	}, context);
}

/** Waits until the main conversation of `harness` holds `count` placed inputs. */
async function placed(harness: OpenHarness, count: number): Promise<void> {
	const root = await harness.durable.root(context);
	await eventually(
		async () => (await root.entries({ order: "descending" }, 20, undefined, context)).items,
		(items) => items.filter((entry) => entry.kind === INPUT_ENTRY).length === count,
	);
}

/** Session `session`'s stand-in name on A's row. */
async function standIn(session: SessionId): Promise<string | undefined> {
	return (await s.store.agents.ofSession.page({ session }, 1, context)).items[0]?.standIn;
}

describe("the first input", () => {
	it("names a session made with a stand-in, from its said text; a second input names nothing", async () => {
		const session = await s.session("Session", { nameFromFirstMessage: true });
		w = await worker(session);
		const harness = await w.harness(context);
		await send(harness, "  Fix the login bug\n\non   Safari ");
		await named(session, "Fix the login bug on Safari");
		// The stand-in goes right after the rename.
		await eventually(
			() => standIn(session),
			(value) => value === "",
		);
		await send(harness, "Something else entirely");
		await placed(harness, 2);
		await named(session, "Fix the login bug on Safari");
		assert.deepEqual(w.errors, []);
	});

	it("names it from an agent's input with a mention and control characters: said words only, NUL a space", async () => {
		const session = await s.session("Session", { nameFromFirstMessage: true });
		w = await worker(session);
		const harness = await w.harness(context);
		const other: InputAuthor = { kind: "agent", session: ids.session("sender"), name: "Other" };
		const mention = { type: "test.note" as MentionTypeName, subject: {}, label: "Plan", at: 0, end: 5 };
		await harness.submit(
			undefined,
			{
				text: "@Plan audit \0 terminators\u0007 ok",
				requestId: uuidv7(),
				author: other,
				mentions: async () => ({
					text: "@Plan audit \0 terminators\u0007 ok",
					mentions: [
						{ mention: { ...mention, outcome: "expanded" }, content: [{ type: "text", text: "the expansion" }] },
					],
				}),
			},
			context,
		);
		await named(session, "@Plan audit terminators ok");
		await eventually(
			() => standIn(session),
			(value) => value === "",
		);
		assert.deepEqual(w.errors, [], "a first input the store's text rule refuses as it is still names the session");
	});

	it("is found past many entries, oldest first, also when it was committed before the worker started", async () => {
		const session = await s.session("Session", { nameFromFirstMessage: true });
		w = await worker(session, NO_NAMING);
		const harness = await w.harness(context);
		// Entries that are no input, more than one read takes, before the first input; then a second input.
		const root = await harness.durable.root(context);
		for (let i = 0; i < 45; i++) await root.submit({ type: "write", entry: { kind: "test.note", data: i } }, context);
		await send(harness, "the first");
		await send(harness, "the second");
		// Both placed (the second once the first run answered): the newest input is not the first.
		await placed(harness, 2);
		const first = w;
		await first.stop(context);
		try {
			w = await worker(session, NAMING, first.path);
			await named(session, "the first");
			assert.deepEqual(w.errors, []);
		} finally {
			await w.close(context);
			w = undefined;
			await first.close(context);
		}
	});

	it("names it after a reload of the harness while it waits", async () => {
		const session = await s.session("Session", { nameFromFirstMessage: true });
		w = await worker(session);
		const before = await w.harness(context);
		await w.reload((await harnessFacet(context)).name, context);
		const after = await eventually(
			() => w!.harness(context),
			(open) => open !== before && !open.closing,
		);
		await send(after, "after the reload");
		await named(session, "after the reload");
		assert.deepEqual(w.errors, []);
	});

	it("is the main conversation's first input: moved while it waits, the new main's, the root's naming nothing", async () => {
		const session = await s.session("Session", { nameFromFirstMessage: true });
		w = await worker(session);
		const harness = await w.harness(context);
		// A branch of the session's tree made main while the naming waits on the root, as a switch will.
		const branch = await harness.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		const moved = conversationKey(branch.id);
		w.settle({ ...SETTINGS, main: moved });
		await until(
			await w.host.registry(SessionSettings, context),
			(now) => now?.known === true && now.main === moved,
			within("the moved main", context),
		);
		await harness.submit(ROOT_CONVERSATION, { text: "the root's", requestId: uuidv7(), author: ANN }, context);
		await send(harness, "the main one's");
		await named(session, "the main one's");
		assert.deepEqual(w.errors, []);
	});

	// Moved here from the harness's rename tool's tests: the agents' rename is the tool's `Workspace.setName`.
	it("keeps an agent's name on a session named from its first message: the naming finds no stand-in name", async () => {
		const session = await s.session("Session", { nameFromFirstMessage: true });
		// Its agents rename it first, as their rename tool does (Rename there: they are Editors of their session).
		await asWorker(
			s,
			session,
			async (ctx) => {
				const ref = await ctx.get(Workspace, { workspace: session });
				await withTicks(ref, "rename")!.setName({ name: "Agent's name" }, ctx);
			},
			context,
		);
		w = await worker(session);
		await send(await w.harness(context), "From the first message");
		await eventually(
			() => standIn(session),
			(value) => value === "",
		);
		await named(session, "Agent's name");
	});

	it("never renames a session named at its make", async () => {
		const session = await s.session("Robot");
		w = await worker(session);
		const harness = await w.harness(context);
		await send(harness, "rename me");
		await send(harness, "or me");
		assert.equal(await standIn(session), "");
		await named(session, "Robot");
	});
});

describe("the name a said text gives", () => {
	it("each run of whitespace or control characters one space, trimmed; nothing said, no name", () => {
		assert.equal(nameFrom("\tFix  the\nbug \r\n"), "Fix the bug", "whitespace runs collapsed and the ends trimmed");
		assert.equal(nameFrom(" \n "), "", "nothing said, no name");
		assert.equal(nameFrom("a\0b\u0007\u001bc\u007f"), "a b c", "control characters a space");
	});

	it("keeps its first 100 characters, never half a surrogate pair", () => {
		assert.equal(nameFrom("x".repeat(150)), "x".repeat(FIRST_MESSAGE_NAME_MAX), "its first 100 characters");
		// A pair across the cut: the whole pair goes.
		const cut = nameFrom(`${"x".repeat(FIRST_MESSAGE_NAME_MAX - 1)}😀 more`);
		assert.equal(cut, "x".repeat(FIRST_MESSAGE_NAME_MAX - 1), "no half a pair left at the cut");
		assert.equal(
			nameFrom(`${"x".repeat(FIRST_MESSAGE_NAME_MAX - 2)}😀 more`),
			`${"x".repeat(FIRST_MESSAGE_NAME_MAX - 2)}😀`,
		);
	});
});

describe("in the coding app", { skip: BROWSER_SKIP }, () => {
	it("the start screen's first message names the session it makes (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			// A model a new session there gets: the start makes nothing without one.
			await testModelProvider(w.page.server, { workspace: w.pi, by: w.page.as }, context);
			await w.page.open(w.at([w.pi]));
			const field = `[data-coding-start-composer] [data-message]`;
			await browser.wait(`document.querySelector(${JSON.stringify(field)}) !== null`);
			await browser.wait(`document.querySelector("[data-sessions-first-login]") === null`);
			// Typed once the screen is still: its place and machine pills come as they load and move the field, so a click
			// to focus it before then can miss it and the words go nowhere (as coding's start-composer test types).
			await browser.settled(field);
			await browser.type(field, "Ship the  rail\nto everyone");
			await browser.wait(`document.querySelector(${JSON.stringify(field)}).textContent.includes("to everyone")`);
			await browser.click("[data-coding-start-composer] [data-composer-send]");
			await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
			const session = await browser.evaluate<string>(`location.pathname.split("/").at(-1)`);
			await w.page.server.host.root(async (ctx) => {
				const ref = await ctx.get(Workspace, { workspace: ids.session(session) });
				const name = "Ship the rail to everyone";
				await until(ref.info, (info) => info.name === name, within("the start screen's session named", ctx));
			}, context);
			await browser.wait(
				`document.querySelector("[data-coding-row='${session}']")?.textContent.includes("Ship the rail to everyone")`,
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
