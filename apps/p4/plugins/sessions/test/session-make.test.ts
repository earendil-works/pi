// The session kind's make form (`session-make.tsx`) through the add sheet, in a browser, on the real store, at both
// widths: the first-login sign-in's own submit sends only its answer (its sheet sits outside the session's form); the
// first-login ask while no model reaches a new session there; Private prefilled from the nearest readable defaults'
// `shared` (Pi's: shared, so unticked) and, ticked, the session made Private in its one commit (the making table's row
// 26); untouched, what it shows is sent, also where the server's nearest defaults are unreadable to the person, and Make
// waits while the nearest readable defaults are listed but not read yet; no name asked, the session made with the kind's
// title as its stand-in (ERNDL-1593). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type ModelChoice,
	SessionDefaultsKind,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { BY } from "../../things/test/kind-server.ts";
import {
	gatedFrames,
	gateFrames,
	heldFrames,
	type PageWorld,
	pageWorld,
	releaseFrames,
} from "../../things/test/page-world.ts";
import { AgentStore } from "../store.ts";

const SESSION = "p4.sessions.session";

/** The sessions right below Team, as the server: whether each is Private. */
async function sessions(w: PageWorld): Promise<readonly (boolean | undefined)[]> {
	const rows = await w.store(
		async (store, ctx) => (await store.workspaces.children.page({ parent: w.team }, 20, ctx)).items,
	);
	return Promise.all(
		rows.map(
			async ({ workspace }) =>
				(await w.store(async (store, ctx) => (await store.workspaces.one.page({ workspace }, 1, ctx)).items))[0]
					?.private,
		),
	);
}

/** A model no new session's agents are offered anywhere: a make that starts with it is refused. */
const NOT_OFFERED = { provider: "no-such-provider", model: "no-such-model", thinking: "off" } as ModelChoice;

/** Session defaults made in `workspace` as the store, sharing new sessions or not, with `model` (none unless given). */
function makeDefaults(
	w: PageWorld,
	workspace: WorkspaceId,
	name: string,
	shared: boolean,
	model: ModelChoice | null = null,
) {
	const defaults = { model, shared, location: null, opensWith: null };
	return w.store((store, ctx) =>
		store.make({ kind: SessionDefaultsKind.name, workspace, name, by: BY, input: { defaults } }, ctx),
	);
}

describe("the session's make form", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";
		it(`sends the privacy it shows, also where the nearest defaults are ones the person can't read (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				// Nested's own defaults share new sessions with a model nobody is offered, but this Editor can't read them (a
				// None row on them): a make leaving either to the server would be shared, or refused for the model.
				const nested = await w.workspace("Nested", w.team);
				const unreadable = await makeDefaults(w, nested, "Managed only", true, NOT_OFFERED);
				await w.role(w.party, "none", { workspace: nested, thing: unreadable });
				await w.recordFrames();
				await w.probe("add-start", { w: nested, start: SESSION });
				// The nearest the person reads are Pi's: shared, so Private unticked.
				await w.shows('[data-things-private-choice][aria-checked="false"]');
				// No name asked (`namedLater`): the kind's title, which the first message replaces.
				assert.ok(
					await w.gone("[data-things-make-name-open]"),
					"no name asked: the first message names the session",
				);
				await w.shows("[data-things-make-named-later]");
				await w.shows("[data-things-make-go]:not([disabled])");
				// Team's readable defaults, keeping sessions Private, come while the page's read of them is held back.
				await gateFrames(w.page, "");
				const readable = await makeDefaults(w, w.team, "Readable", false);
				try {
					await eventually(
						() => heldFrames(w.page),
						(frames) => frames.some((frame) => frame.kind === "hold" && frame.params.includes(readable)),
					);
					// Listed, not read yet: Make waits for what the form will show.
					await w.shows("[data-things-make-go][disabled]");
				} finally {
					await releaseFrames(w.page);
				}
				await w.shows('[data-things-private-choice][aria-checked="true"]');
				await w.shows("[data-things-make-go]:not([disabled])");
				await browser.click("[data-things-make-go]");
				await browser.wait(
					`document.querySelector("[data-added]").textContent !== "" || document.querySelector("[data-things-error]") !== null`,
				);
				assert.ok(await w.gone("[data-things-error]"), "made with the model shown (none), not refused for another");
				const made = await browser.text("[data-added]");
				const [line] = await w.store(
					async (store, ctx) =>
						(await store.workspaces.one.page({ workspace: ids.workspace(made) }, 1, ctx)).items,
				);
				assert.equal(line?.private, true, "Private as shown");
				assert.equal(line?.name, "Session", "the kind's title, the stand-in its first message replaces");
				const [row] = await w.page.server.host.root(
					async (ctx) =>
						(await (await ctx.get(AgentStore, {})).agents.ofSession.page({ session: ids.session(made) }, 1, ctx))
							.items,
					context,
				);
				assert.equal(row?.standIn, "Session", "the add sheet's session keeps the kind's title as its stand-in");
			} finally {
				await w.close();
			}
		});

		it(`the first-login sign-in's submit sends only its answer, never the session's make (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				await w.recordFrames();
				await w.probe("add-start", { start: SESSION });
				await browser.click("[data-sessions-sign-in]");
				await browser.click('[data-things-make="p4.providers.anthropic"]');
				await browser.click('[data-providers-method-item="api_key"]');
				await w.shows('[data-providers-prompt="secret"]');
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
				assert.deepEqual(await sessions(w), [], "no session made");
			} finally {
				await w.close();
			}
		});

		it(`asks for a first login, prefills Private from the nearest defaults, makes it Private when ticked (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				await w.probe("add-start", { start: SESSION });
				await w.shows("[data-sessions-make]");
				// No model provider reaches a new session here yet.
				await w.shows("[data-sessions-make] [data-sessions-first-login]");
				// Pi's defaults share new sessions: Private starts unticked.
				assert.equal(
					await browser.evaluate(
						`document.querySelector("[data-things-private-choice]").getAttribute("aria-checked")`,
					),
					"false",
				);
				await browser.click("[data-things-private-choice]");
				// The form tells the frame after its render: Make sends what the form shows once it shows it.
				await w.shows('[data-things-private-choice][aria-checked="true"]');
				await w.shows("[data-things-make-go]:not([disabled])");
				await browser.click("[data-things-make-go]");
				await browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
				assert.deepEqual(await sessions(w), [true]);
				// Untouched, Private shows the nearest readable defaults' (shared), and that is what is sent.
				await browser.click("[data-open-dialog]");
				await w.shows("[data-things-make-go]:not([disabled])");
				await browser.click("[data-things-make-go]");
				const both = await eventually(
					() => sessions(w),
					(made) => made.length === 2,
				);
				assert.deepEqual(both.toSorted(), [false, true]);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
