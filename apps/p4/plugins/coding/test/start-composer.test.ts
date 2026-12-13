// The coding app's start screen (`start-composer.tsx`) making a session, in a browser, at both widths: the session it
// makes takes the privacy of the nearest session defaults the person reads, also where nearer ones they can't read
// would share it and name a model nobody is offered (made Private, with the model shown, never refused); the
// first-login sign-in's submit sends only its answer, never a session; a message sent before the place's Defaults have
// loaded waits for them and starts the session (never "A session can't be started here"); placed by another app through
// its token (`StartComposer`), the session its first message made goes to the app's `onStarted`, the address left
// alone. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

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

/** The start screen's field and its Send. */
const FIELD = "[data-coding-start-composer] [data-message]";
const SEND = "[data-coding-start-composer] [data-composer-send]";

/**
 * Waits until the start screen is drawn for good around its field: the machine and folder pill comes once the place's
 * Defaults load and, on a phone, wraps onto a line of its own above the field, moving it after a click was aimed.
 */
async function stillScreen(browser: Browser): Promise<void> {
	await browser.wait(`document.querySelector("[data-coding-start-composer] [data-sessions-location]") !== null`);
	await browser.settled(FIELD);
}

describe("the start screen's session", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";
		it(`takes the privacy of the nearest defaults the person reads, past ones they can't read (${width})`, async () => {
			// Leo, a member of p3: Nested's own defaults share new sessions with a model nobody is offered, but he can't
			// read them (a None row on them); Mid's above them, which he reads, keep sessions Private.
			const w = await codingWorld(viewport, "light", "member");
			try {
				const { browser } = w.page;
				await testModelProvider(
					w.page.server,
					{ workspace: w.pi, by: await owner(w.page.server, context) },
					context,
				);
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
				await browser.wait(
					`document.querySelector(${JSON.stringify(FIELD)}).textContent.includes("Tidy the build")`,
				);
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

		it(`a message sent before the place's Defaults have loaded waits for them and starts the session (${width})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await testModelProvider(
					w.page.server,
					{ workspace: w.pi, by: await owner(w.page.server, context) },
					context,
				);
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

		it(`placed by another app, hands the session it started to onStarted and leaves the address (${width})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", ["test/plugins/coding-start-probe"]);
			try {
				const { browser } = w.page;
				await testModelProvider(
					w.page.server,
					{ workspace: w.pi, by: await owner(w.page.server, context) },
					context,
				);
				const address = `${pathTo([w.pi, w.p3])}?app=p4-coding-start-probe.app`;
				await w.page.open(address);
				await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
				await stillScreen(browser);
				await browser.type(FIELD, "Started elsewhere");
				await browser.wait(
					`document.querySelector(${JSON.stringify(FIELD)}).textContent.includes("Started elsewhere")`,
				);
				await browser.click(SEND);
				await browser.wait(`document.querySelector("[data-test-started]") !== null`);
				const started = await browser.evaluate<string>(
					`document.querySelector("[data-test-started]").getAttribute("data-test-started")`,
				);
				const made = await eventually(
					() => w.store((store, ctx) => store.children(w.p3, ctx)),
					(rows) => rows.length === 2,
				);
				assert.ok(
					made.some((row) => row.workspace === started),
					"the session made in p3 is the one handed over",
				);
				assert.equal(
					await browser.evaluate<string>("location.pathname + location.search"),
					address,
					"nothing navigated",
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`the first-login sign-in's submit sends only its answer, never a session (${width})`, async () => {
			// No model provider anywhere yet: the start screen asks for a first login.
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await recordFrames(w.page);
				await w.page.open(w.at([w.pi]));
				await browser.wait(
					`document.querySelector("[data-coding-start-composer] [data-sessions-sign-in]") !== null`,
				);
				const before = await sessions(w, w.pi);
				await browser.click("[data-coding-start-composer] [data-sessions-sign-in]");
				await browser.click('[data-things-make="pi.providers.anthropic"]');
				// The first method's attempt draws its steps below the methods once it starts, and the centred dialog grows
				// around them: wait for its first question (a choice of how to sign in), or the click aimed at the API key's
				// row lands on what moved under it.
				await browser.wait(
					`document.querySelector("[data-providers-sign-in] :is([data-providers-prompt], [data-providers-option])") !== null`,
				);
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
	}
});
