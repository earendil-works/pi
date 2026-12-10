// A session row's status mark (`session-mark.tsx`, `SessionMark`; target §20) in a browser on the real store, at the
// phone's and the desktop's widths, light and dark, in a Selection's rows and a level's children: each status drawn
// (failed before working, working before unread, unread, idle as an empty slot), named by its status for assistive
// technology, a failure's reason as its name and its tooltip under a pointer, nothing interactive in it; the reader's
// read mark set to the newest answer turns unread to idle live; a list that takes the component once reads the
// components' registry once however many rows it draws (Astra, round 1). Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { type Attention, type SessionId, sessionOf } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids, SHOTS } from "@earendil-works/p4/v1/testing";
import { LOOKS, type PageWorld, pageWorld } from "../../things/test/page-world.ts";
import type { SessionSummary } from "../contract.ts";
import { ReadAt, SessionWorkspace } from "../contract.ts";

const PLUGINS = ["test/plugins/session-marks-probe"];

/** A session in Team with its facts and summary, and the page's person's read mark on it (none: never read). */
async function session(
	w: PageWorld,
	name: string,
	{ attention, summary, read }: { attention: Attention; summary: SessionSummary; read?: number },
): Promise<SessionId> {
	const session = sessionOf(await w.workspace(name, w.team, SessionWorkspace.name));
	await w.store((s, ctx) =>
		s.setFacts({ kind: SessionWorkspace.name, row: session, touchedAt: ids.epochMs(1), attention, summary }, ctx),
	);
	if (read !== undefined) await setRead(w, session, read);
	return session;
}

/** The page's person's read mark on `session`, set as server code. */
async function setRead(w: PageWorld, session: SessionId, value: number): Promise<void> {
	const person = w.page.as.person;
	await w.store((s, ctx) =>
		s.setMark({ person, workspace: session, row: session, mark: ReadAt.name, value: ids.epochMs(value) }, ctx),
	);
}

/** The mark drawn in row `id`: its status and accessible name (`null`: none, hidden from assistive technology). */
async function markIn(w: PageWorld, id: string): Promise<{ status: string; name: string | null; hidden: boolean }> {
	return (await w.page.browser.evaluate(`(() => {
		const mark = document.querySelector('[data-row="${id}"] [data-session-mark]');
		return {
			status: mark.dataset.sessionMark,
			name: mark.getAttribute("aria-label"),
			hidden: mark.getAttribute("aria-hidden") === "true",
		};
	})()`)) as { status: string; name: string | null; hidden: boolean };
}

describe("a session row's status mark", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		it(`draws each status in a Selection and a level, named, a failure's reason as its tooltip (${look})`, async () => {
			const w = await pageWorld({ plugins: PLUGINS, viewport, colorScheme });
			try {
				const failed = await session(w, "Failed", {
					attention: "failed",
					summary: { run: "failed", reason: "model_error", busy: 0, answeredAt: ids.epochMs(1200) },
					read: 900,
				});
				// Failed comes before unread; without a reason it is named by its status alone.
				const failedUnread = await session(w, "Failed unread", {
					attention: "failed",
					summary: { run: "failed", busy: 0, answeredAt: ids.epochMs(1200) },
					read: 900,
				});
				const unread = await session(w, "Unread", {
					attention: "none",
					summary: { run: "idle", busy: 0, answeredAt: ids.epochMs(1200) },
					read: 900,
				});
				// Working comes before unread: a run under way, its reader behind what it answered before.
				const working = await session(w, "Working", {
					attention: "working",
					summary: { run: "busy", busy: 1, answeredAt: ids.epochMs(1200) },
					read: 900,
				});
				const idle = await session(w, "Idle", {
					attention: "none",
					summary: { run: "idle", busy: 0, answeredAt: ids.epochMs(1200) },
				});
				const expected = [
					[failed, { status: "failed", name: "Failed: model_error", hidden: false }],
					[failedUnread, { status: "failed", name: "Failed", hidden: false }],
					[unread, { status: "unread", name: "Unread", hidden: false }],
					[working, { status: "working", name: "Working", hidden: false }],
					[idle, { status: "idle", name: null, hidden: true }],
				] as const;
				for (const probe of ["selection", "children"]) {
					await w.probe(probe);
					await w.shows(`[data-row="${idle}"] [data-session-mark]`);
					for (const [id, mark] of expected) assert.deepEqual(await markIn(w, id), mark, `${probe}: ${id}`);
				}
				// Nothing in a mark is interactive (a row may be one button with the mark inside): no focus stop, no
				// button.
				assert.equal(
					await w.page.browser.evaluate(
						`document.querySelector("[data-marks-probe] [tabindex], [data-marks-probe] button") === null`,
					),
					true,
				);
				if (!viewport.phone) {
					// The failure's reason as the mark's tooltip under a resting pointer.
					const box = await w.page.browser.box(`[data-row="${failed}"] [data-session-mark]`);
					const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
					await w.page.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
					await w.shows("[data-session-mark-reason]");
					assert.equal(await w.page.browser.text("[data-session-mark-reason]"), "model_error");
				}
				await w.page.browser.screenshot(join(SHOTS, `session-mark-${look.replace(", ", "-")}.png`));
				// Read up to the newest answer: unread turns idle, live.
				await setRead(w, unread, 1200);
				await w.page.browser.wait(
					`document.querySelector('[data-row="${unread}"] [data-session-mark]')?.dataset.sessionMark === "idle"`,
				);
			} finally {
				await w.close();
			}
		});
	}

	it("reads the components' registry once for a list, not once per row (Astra, round 1)", async () => {
		const w = await pageWorld({ plugins: PLUGINS });
		try {
			const first = await w.workspace("First", w.team, ids.kind("pi.sessions.session"));
			await w.probe("selection");
			await w.shows(`[data-row="${first}"] [data-session-mark]`);
			const reads = () => w.page.browser.evaluate("Number(document.body.dataset.componentReads)");
			const before = await reads();
			for (const name of ["Second", "Third", "Fourth"]) {
				const id = await w.workspace(name, w.team, ids.kind("pi.sessions.session"));
				await w.shows(`[data-row="${id}"] [data-session-mark]`);
			}
			assert.equal(await reads(), before);
		} finally {
			await w.close();
		}
	});
});
