// The coding app's start screen (`start-composer.tsx`) making a session, in a browser (the privacy, the Defaults' wait
// and the first-login submit on a desktop, the rest at both widths): the session it makes takes the privacy of the
// nearest session defaults the person reads, also where nearer ones they can't read would share it and name a model
// nobody is offered (made Private, with the model shown, never refused); the first-login sign-in's submit sends only
// its answer, never a session; a message sent before the place's Defaults have loaded waits for them and starts the
// session (never "A session can't be started here"). Page audit round 2: with no Defaults the person reads but Private
// ones there, the session is Private (the page never sends "shared"); a place the person can't reach, and a session
// (whose `makes` offers no session kind though its Make is there), say at once that no session starts there; a message
// whose start screen closes before it went comes back to the field with why; a host moving the token to another place
// starts it afresh. Sent again, such a message goes into the session its failed first try made, never another one.
// Its composer stands where a session's does, on a wide and a narrow desktop and a phone (the field's frame, its text
// and the footer's), the first-login card on the field's edges; on a desktop the field's middle about 40% down the
// screen, on a phone the block at the top, the question still as the block grows.
// Placed by another app through its token, the session handed to its `onStarted`: page stand-ins
// (`start-composer.stand-ins.test.tsx`, ERNDL-1768). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/p4/v1";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import { SessionDefaultsKind } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	type Browser,
	DESKTOP,
	owner,
	PHONE,
	Place,
	testModelProvider,
} from "@earendil-works/p4/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { gatedFrames, gateFrames, heldFrames, pathTo, recordFrames, releaseFrames } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";

/** A model no new session's agents are offered anywhere: a session that starts with it is refused. */
const NOT_OFFERED = { provider: "no-such-provider", model: "no-such-model", thinking: "off" } as ModelChoice;

/** Session defaults made in `workspace` as the store, sharing new sessions or not, with `model` (none unless given). */
function makeDefaults(w: CodingWorld, workspace: WorkspaceId, shared: boolean, model: ModelChoice | null = null) {
	const defaults = { model, shared, location: null, opensWith: null };
	return w.store((store, ctx) =>
		store.make({ kind: SessionDefaultsKind.name, workspace, name: "Defaults", by: BY, input: { defaults } }, ctx),
	);
}

/** The sessions right below `parent`, as the server: whether each is Private. */
async function sessions(w: CodingWorld, parent: WorkspaceId): Promise<readonly (boolean | undefined)[]> {
	const rows = await w.store(async (store, ctx) => await store.children(parent, ctx));
	return Promise.all(
		rows.map(async ({ workspace }) => (await w.store((store, ctx) => store.workspace(workspace, ctx)))?.private),
	);
}

/** The workspaces right below `parent`, as the server. */
async function children(w: CodingWorld, parent: WorkspaceId): Promise<readonly WorkspaceId[]> {
	const rows = await w.store(async (store, ctx) => await store.children(parent, ctx));
	return rows.map(({ workspace }) => workspace);
}

/** The start screen's field and its Send. */
const FIELD = "[data-coding-start-composer] [data-message]";
const SEND = "[data-coding-start-composer] [data-composer-send]";

/**
 * Waits until the start screen is drawn for good around its field: the machine and folder pill (or, while a failed
 * first message's session is kept, its location read only; with no project and a scratch folder, "without a project")
 * comes once the place's Defaults load and, on a phone, wraps
 * onto a line of its own above the field, moving it after a click was aimed.
 */
async function stillScreen(browser: Browser): Promise<void> {
	await browser.wait(
		`document.querySelector("[data-coding-start-composer] :is([data-sessions-location], [data-sessions-location-words], [data-coding-start-scratch], [data-coding-start-change-folder])") !== null`,
	);
	await browser.settled(FIELD);
}

describe("the start screen's session", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";

		// Page audit round 2 (coding D1): with no Defaults he reads, the page sent `shared: true`, overriding Private ones.
		it(`is Private where the only Defaults, which the person can't read, keep sessions Private (${width})`, async () => {
			const w = await codingWorld(viewport, "light", "member");
			try {
				const { browser } = w.page;
				await testModelProvider(
					w.page.server,
					{ workspace: w.pi, by: await owner(w.page.server, context) },
					context,
				);
				const nested = await w.store((store, ctx) =>
					store.makeWorkspace({ kind: Place.name, workspace: w.p3, name: "Nested", input: {}, by: BY }, ctx),
				);
				const unreadable = await makeDefaults(w, nested, false);
				const party = { kind: "person", person: w.page.as.person } as const;
				await w.store((store, ctx) =>
					store.setRole({ workspace: nested, thing: unreadable, party, role: "none", source: BY, by: BY }, ctx),
				);
				await w.page.open(`/-/~new/${nested}?app=pi.coding.app`);
				await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
				await stillScreen(browser);
				await browser.type(FIELD, "Keep it to us");
				await browser.wait(
					`document.querySelector(${JSON.stringify(FIELD)}).textContent.includes("Keep it to us")`,
				);
				await browser.click(SEND);
				await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
				assert.deepEqual(
					await eventually(
						() => sessions(w, nested),
						(made) => made.length === 1,
					),
					[true],
					"made Private as the Defaults there say, never shared by the page",
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Page audit round 2 (coding C1): the first message's send lived only while the start screen showed; leaving it
		// first lost the message (the field had emptied, the send never settled).
		it(`gives a message back to the field when its start screen closes before it went (${width})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await testModelProvider(
					w.page.server,
					{ workspace: w.pi, by: await owner(w.page.server, context) },
					context,
				);
				await recordFrames(w.page);
				// Global settings from the rail's foot (on a phone, in its drawer) and Back: the history entry ahead is a
				// screen whose holds linger, so going Forward to it later reads nothing before it draws.
				await w.page.open(`/-/~new/${w.p3}?app=pi.coding.app`);
				await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
				if (viewport.phone) {
					await browser.click("[data-coding-rail-open]");
					await browser.settled("[data-coding-drawer]");
				}
				await browser.click('[data-coding-pi-settings="off"]');
				await browser.wait(`document.querySelector("[data-coding-place-settings]") !== null`);
				await browser.back();
				await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
				await stillScreen(browser);
				await browser.type(FIELD, "Kept for later");
				await browser.wait(
					`document.querySelector(${JSON.stringify(FIELD)}).textContent.includes("Kept for later")`,
				);
				// The new session's conversation is never held while the screen shows: its send waits.
				await gateFrames(w.page, "agent-conversation");
				await browser.click(SEND);
				await eventually(
					() => sessions(w, w.p3),
					(made) => made.length === 2,
				);
				await gatedFrames(w.page);
				// Forward to Global settings closes the start screen; Back shows it again, the message in its field.
				await browser.forward();
				await browser.wait(`document.querySelector("[data-coding-start-composer]") === null`);
				await browser.back();
				await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
				await browser.wait(
					`document.querySelector(${JSON.stringify(FIELD)}).textContent.includes("Kept for later")`,
				);
				await browser.wait(
					`document.querySelector("[data-coding-start-composer]").textContent.includes("couldn't be sent")`,
				);
				await releaseFrames(w.page);
			} finally {
				await w.close();
			}
		});

		// Page audit round 2 follow-up (coding C1): a first message that failed after its session was made
		// left that session empty, and sending it again made another one.
		it(`sends a message tried again into the session its failed first try made (${width})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await testModelProvider(
					w.page.server,
					{ workspace: w.pi, by: await owner(w.page.server, context) },
					context,
				);
				await recordFrames(w.page);
				// Global settings and Back, so Forward later closes the start screen (as "gives a message back" does).
				await w.page.open(`/-/~new/${w.p3}?app=pi.coding.app`);
				await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
				if (viewport.phone) {
					await browser.click("[data-coding-rail-open]");
					await browser.settled("[data-coding-drawer]");
				}
				await browser.click('[data-coding-pi-settings="off"]');
				await browser.wait(`document.querySelector("[data-coding-place-settings]") !== null`);
				await browser.back();
				await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
				await stillScreen(browser);
				const before = await children(w, w.p3);
				await browser.type(FIELD, "Second time lucky");
				await browser.wait(
					`document.querySelector(${JSON.stringify(FIELD)}).textContent.includes("Second time lucky")`,
				);
				// The first try's session is made, its conversation never answers while the screen shows.
				await gateFrames(w.page, "agent-conversation");
				await browser.click(SEND);
				const tried = await eventually(
					() => children(w, w.p3),
					(rows) => rows.length === before.length + 1,
				);
				const made = tried.find((session) => !before.includes(session));
				await gatedFrames(w.page);
				// The start screen closes: the message comes back to the field.
				await browser.forward();
				await browser.wait(`document.querySelector("[data-coding-start-composer]") === null`);
				await browser.back();
				await browser.wait(
					`document.querySelector("[data-coding-start-composer]")?.textContent.includes("couldn't be sent") === true`,
				);
				await releaseFrames(w.page);
				await stillScreen(browser);
				await browser.wait(
					`document.querySelector(${JSON.stringify(FIELD)}).textContent.includes("Second time lucky")`,
				);
				await browser.click(SEND);
				await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
				assert.ok(
					(await browser.evaluate<string>("location.pathname")).includes(`${made}`),
					"the session the first try made opens",
				);
				assert.deepEqual(await children(w, w.p3), tried, "no second session made");
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Page audit round 2 (coding D2, D3): Start waited for the models at a place the person can't reach, and offered
		// Send on a leaf whose Make makes things but no session.
		it(`says at once that no session starts at a place the person can't reach, or in a session (${width})`, async () => {
			const w = await codingWorld(viewport, "light", "member");
			try {
				const { browser } = w.page;
				const elsewhere = await w.store((store, ctx) =>
					store.makeWorkspace({ kind: Place.name, workspace: w.pi, name: "Elsewhere", input: {}, by: BY }, ctx),
				);
				const refusal = `document.querySelector("[data-coding-start-composer] [data-error-line]")?.textContent ?? null`;
				await w.page.open(`/-/~new/${elsewhere}?app=pi.coding.app`);
				await browser.wait(`${refusal} !== null`);
				// Its Where says so too, never an empty pill.
				await browser.wait(`document.querySelector("[data-coding-where]")?.textContent === "Not available"`);
				// In a session (Deploy fix, where Leo may make documents): its Make is there, no session kind among its makes.
				await w.page.open(`/-/~new/${w.deployFix}?app=pi.coding.app`);
				await browser.wait(`${refusal} === "A session can't be started here."`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Page audit round 2 (coding D7): the token kept the first place's Where (`useState(place)`) when its host moved it.
		it(`starts afresh at another place when its host moves it (${width})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", ["test/plugins/coding-start-probe"]);
			try {
				const { browser } = w.page;
				await w.page.open(`${pathTo([w.pi, w.p3])}?app=p4-coding-start-probe.app`);
				await browser.wait(`document.querySelector('[data-coding-where="${w.p3}"]') !== null`);
				await browser.click("[data-test-up]");
				await browser.wait(`document.querySelector('[data-coding-start-composer="${w.pi}"]') !== null`);
				assert.equal(
					await browser.evaluate<string | null>(
						`document.querySelector("[data-coding-where]")?.getAttribute("data-coding-where") ?? null`,
					),
					w.pi,
					"Where at the new place",
				);
			} finally {
				await w.close();
			}
		});
	}

	it("the first-login sign-in's submit sends only its answer, never a session (desktop)", async () => {
		// No model provider anywhere yet: a send asks for a first login.
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await recordFrames(w.page);
			await w.page.open(w.at([w.pi]));
			await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
			await stillScreen(browser);
			await browser.type(FIELD, "Tidy the build");
			await browser.click(SEND);
			await browser.wait(`document.querySelector("[data-coding-start-composer] [data-sessions-sign-in]") !== null`);
			const before = await sessions(w, w.pi);
			await browser.click("[data-coding-start-composer] [data-sessions-sign-in]");
			await browser.click('[data-things-make="pi.providers.anthropic"]');
			// The form's Sign in comes under the methods once they load, and the centred dialog grows around it: wait for
			// it, or the click aimed at the API key's row lands on what moved under it.
			await browser.wait(`document.querySelector("[data-providers-sign-in] [data-providers-start]") !== null`);
			await browser.click('[data-providers-method-item="api_key"]');
			await browser.click("[data-providers-start]");
			await browser.wait(`document.querySelector('[data-providers-prompt="secret"]') !== null`);
			await browser.type("[data-providers-prompt]", "sk-test-no-network");
			await gateFrames(w.page, "");
			try {
				await browser.click("[data-providers-submit]");
				await gatedFrames(w.page);
				const calls = (await heldFrames(w.page)).filter((frame) => frame.kind === "call");
				assert.equal(calls.length, 1, "the sign-in's answer alone");
			} finally {
				await releaseFrames(w.page);
			}
			assert.deepEqual(await sessions(w, w.pi), before, "no session made");
		} finally {
			await w.close();
		}
	});

	it("a message sent before the place's Defaults have loaded waits for them and starts the session (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await testModelProvider(w.page.server, { workspace: w.pi, by: await owner(w.page.server, context) }, context);
			// The page's frames from its read of the Session defaults on held back: they haven't loaded when it sends.
			await recordFrames(w.page);
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.gate.match = ${JSON.stringify(SessionDefaultsKind.name)}`,
			});
			await w.page.open(`/-/~new/${w.p3}?app=pi.coding.app`);
			await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
			await browser.settled(FIELD);
			await browser.type(FIELD, "Start right away");
			await browser.wait(
				`document.querySelector(${JSON.stringify(FIELD)}).textContent.includes("Start right away")`,
			);
			await gatedFrames(w.page);
			await browser.click(SEND);
			await releaseFrames(w.page);
			await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
			assert.deepEqual(
				await eventually(
					() => sessions(w, w.p3),
					(made) => made.length === 2,
				),
				[false, false],
				"Deploy fix and the new session, never refused",
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("takes the privacy of the nearest defaults the person reads, past ones they can't read (desktop)", async () => {
		// Leo, a member of p3: Nested's own defaults share new sessions with a model nobody is offered, but he can't
		// read them (a None row on them); Mid's above them, which he reads, keep sessions Private.
		const w = await codingWorld(DESKTOP, "light", "member");
		try {
			const { browser } = w.page;
			await testModelProvider(w.page.server, { workspace: w.pi, by: await owner(w.page.server, context) }, context);
			const plain = (name: string, parent: WorkspaceId) =>
				w.store((store, ctx) =>
					store.makeWorkspace({ kind: Place.name, workspace: parent, name, input: {}, by: BY }, ctx),
				);
			const mid = await plain("Mid", w.p3);
			const nested = await plain("Nested", mid);
			const unreadable = await makeDefaults(w, nested, true, NOT_OFFERED);
			const party = { kind: "person", person: w.page.as.person } as const;
			await w.store((store, ctx) =>
				store.setRole({ workspace: nested, thing: unreadable, party, role: "none", source: BY, by: BY }, ctx),
			);
			await makeDefaults(w, mid, false);
			// The start screen at Nested, as a new session there opens it.
			await w.page.open(`/-/~new/${nested}?app=pi.coding.app`);
			await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
			await browser.wait(`document.querySelector("[data-sessions-first-login]") === null`);
			// Typed once the screen is still (its place and machine pills come as they load, moving the field).
			await stillScreen(browser);
			await browser.type(FIELD, "Tidy the build");
			await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}).textContent.includes("Tidy the build")`);
			await browser.click(SEND);
			await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
			assert.deepEqual(
				await eventually(
					() => sessions(w, nested),
					(made) => made.length === 1,
				),
				[true],
				"made Private as Mid's defaults say, not shared as the unreadable ones would",
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

/**
 * A page expression: where the composer under `root` stands, in px to a 100th: its field's frame, its prompt's text,
 * the footer's first text and, while it shows, the first-login card's edges; and down the page, the question's top, its
 * distance below the start screen's top and the field's middle as a share of that screen's height (none outside it).
 */
const composerAt = (root: string) => `(() => {
	const at = document.querySelector(${JSON.stringify(root)});
	const px = (value) => Math.round(value * 100) / 100;
	const field = at.querySelector("[data-composer-field]").getBoundingClientRect();
	const prompt = at.querySelector("[data-message]");
	const footer = document.createTreeWalker(at.querySelector("[data-composer-footer]"), NodeFilter.SHOW_TEXT);
	let first = footer.nextNode();
	while (first !== null && first.textContent.trim() === "") first = footer.nextNode();
	const range = document.createRange();
	range.selectNodeContents(first);
	const card = at.querySelector("[data-coding-start-login]")?.getBoundingClientRect();
	const screen = document.querySelector("[data-coding-start]")?.getBoundingClientRect();
	return {
		question: px(at.querySelector("h2")?.getBoundingClientRect().top ?? 0),
		belowTop: screen === undefined ? undefined : px(at.querySelector("h2").getBoundingClientRect().top - screen.top),
		middle: screen === undefined ? undefined : px(((field.top + field.bottom) / 2 - screen.top) / screen.height),
		frame: [px(field.left), px(field.right)],
		prompt: px(prompt.getBoundingClientRect().left + parseFloat(getComputedStyle(prompt).paddingLeft)),
		footer: px(range.getBoundingClientRect().left),
		card: card === undefined ? undefined : [px(card.left), px(card.right)],
	};
})()`;

/** A composer's place as `composerAt` measures it. */
type ComposerAt = {
	readonly question: number;
	readonly belowTop: number | undefined;
	readonly middle: number | undefined;
	readonly frame: readonly [number, number];
	readonly prompt: number;
	readonly footer: number;
	readonly card: readonly [number, number] | undefined;
};

/** Where the composer stands, without the card. */
const placeOf = ({ frame, prompt, footer }: ComposerAt) => ({ frame, prompt, footer });

/**
 * Desktop windows beside the sidebar: too narrow for the conversation's wide column (900px), and wide with the column
 * narrower than its cap (1000px), where the column's padding and the field's hang both count.
 */
const NARROW_DESKTOP = { ...DESKTOP, width: 900 };
const MID_DESKTOP = { ...DESKTOP, width: 1000 };

/** A desktop window as narrow as a phone's form (below 48rem), worked with a pointer. */
const PHONE_WIDE_DESKTOP = { ...DESKTOP, width: 606 };

describe("the start screen's composer", { skip: BROWSER_SKIP }, () => {
	it("stands where a session's composer does, its first-login card on the field's edges, the question still as the block grows", async () => {
		// No model provider: a send shows the first-login card above the field.
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			for (const viewport of [DESKTOP, MID_DESKTOP, NARROW_DESKTOP, PHONE_WIDE_DESKTOP, PHONE]) {
				const width = `${viewport.width}px`;
				await browser.size(viewport);
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
				await browser.wait(`document.querySelector("[data-coding-session] [data-composer-footer]") !== null`);
				await browser.settled("[data-coding-session] [data-composer-field]");
				const session = placeOf(await browser.evaluate<ComposerAt>(composerAt("[data-coding-session]")));
				await w.page.open("/?app=pi.coding.app");
				await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
				await stillScreen(browser);
				const start = await browser.evaluate<ComposerAt>(composerAt("[data-coding-start-composer]"));
				assert.deepEqual(placeOf(start), session, width);
				await browser.type(FIELD, "Tidy the build");
				await browser.click(SEND);
				await browser.wait(`document.querySelector("[data-coding-start-login]") !== null`);
				await browser.settled("[data-coding-start-login]");
				const asked = await browser.evaluate<ComposerAt>(composerAt("[data-coding-start-composer]"));
				assert.deepEqual(asked.card, asked.frame, `${width}: the card on the field's edges`);
				assert.equal(asked.question, start.question, `${width}: the question stays as the card comes`);
				// With a pointer the field's middle about 40% down the screen, a narrow window too; on a phone at the top.
				const middle = start.middle ?? 0;
				// At the top the question stands below the screen's and the block's padding, the mark and a gap (84px); placed
				// as on a desktop, 100px further down.
				if (viewport.phone)
					assert.ok((start.belowTop ?? 0) < 120, `${width}: the block at the top, ${start.belowTop}`);
				else assert.ok(Math.abs(middle - 0.4) < 0.03, `${width}: the field's middle 40% down, ${middle}`);
				// A project's own view places the token in the app's inset under its header: the same column once the
				// column is at its cap and centred.
				if (viewport === DESKTOP) {
					await w.page.open(w.at([w.pi, w.p3]));
					await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
					await stillScreen(browser);
					const project = await browser.evaluate<ComposerAt>(composerAt("[data-coding-start-composer]"));
					assert.deepEqual(placeOf(project), session, `${width}: a project's view`);
				}
			}
		} finally {
			await w.close();
		}
	});
});
