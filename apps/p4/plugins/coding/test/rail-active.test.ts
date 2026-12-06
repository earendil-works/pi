// The rail's Active section: a working session shows up, stays while unread once idle, and leaves when its
// reader's read mark reaches its newest answer; a failed one stays; a row opens the session in the app. Phone (the
// rail as the main area at the start) and desktop (the sidebar); a pick whose path arrives after Back closed the drawer
// moves nothing (the view host drops an open whose history entry was left).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
	MyMarks,
	NO_TIME,
	ReadAt,
	type SessionId,
	SessionWorkspace,
} from "@earendil-works/p4/v1";
import { setRowFacts, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import {
	gatedFrames,
	gateFrames,
	heldFrames,
	recordFrames,
	releaseFrames,
	sentFrames,
} from "../../things/test/page-world.ts";
import { frames } from "../../transcript/test/page-tools.ts";
import { codingWorld } from "./world.ts";

/** A session row's facts: `attention` and the newest answer at `answeredAt`. */
function facts(attention: "none" | "working" | "failed", answeredAt: EpochMs) {
	const run = attention === "working" ? "busy" : attention === "failed" ? "failed" : "idle";
	return {
		touchedAt: epochNow(),
		attention,
		summary: { run, busy: attention === "working" ? 1 : 0, answeredAt },
	} as const;
}

describe("the rail's Active section", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`lists working, failed and unread sessions, live (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const person = { kind: "person", person: w.page.as.person, name: w.page.as.name } as const;
				const publish = (row: SessionId, values: ReturnType<typeof facts>) =>
					w.page.server.host.root(async (ctx) => {
						await setRowFacts(await ctx.get(Things, {}), SessionWorkspace, { row, ...values }, ctx);
					}, context);
				const read = (value: number) =>
					w.page.server.host.root(
						async (ctx) =>
							(await ctx.get(MyMarks, {})).set(
								{ workspace: w.deployFix, row: w.deployFix, mark: ReadAt.name, value },
								ctx,
							),
						context,
						{ principal: person },
					);
				const row = (id: string) => `document.querySelector("[data-coding-active-row='${id}']")`;
				await read(1);
				await w.page.open(w.at([w.pi, w.coding]));
				await browser.wait(`document.querySelector("[data-coding-rail]") !== null`);
				assert.equal(await browser.evaluate(`document.querySelector("[data-coding-active]") === null`), true);
				await publish(w.deployFix, facts("working", NO_TIME));
				await publish(w.loose, facts("failed", NO_TIME));
				await browser.wait(`${row(w.deployFix)} !== null && ${row(w.loose)} !== null`);
				// Idle with an answer its reader hasn't seen: still active (unread), then read: gone; the failed one stays.
				await publish(w.deployFix, facts("none", ids.epochMs(1000)));
				await browser.wait(`${row(w.deployFix)}?.querySelector("[data-session-mark='unread']") != null`);
				await read(1000);
				await browser.wait(`${row(w.deployFix)} === null`);
				assert.equal(await browser.evaluate(`${row(w.loose)} !== null`), true);
				// A row opens its session in the app.
				await browser.click(`[data-coding-active-row='${w.loose}'] [data-coding-active-open]`);
				await browser.wait(
					`location.pathname + location.search === ${JSON.stringify(w.at([w.pi, w.coding, w.loose]))}`,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("an Active pick and Back", { skip: BROWSER_SKIP }, () => {
	it("moves nothing when the pick's path arrives after Back closed the drawer (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.server.host.root(async (ctx) => {
				await setRowFacts(
					await ctx.get(Things, {}),
					SessionWorkspace,
					{ row: w.loose, ...facts("failed", NO_TIME) },
					ctx,
				);
			}, context);
			await recordFrames(w.page);
			const start = w.at([w.pi, w.coding, w.p3]);
			await w.page.open(start);
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			await browser.click("[data-coding-rail-open]");
			const pick = `[data-coding-active-row='${w.loose}'] [data-coding-active-open]`;
			await browser.wait(`document.querySelector(${JSON.stringify(pick)}) !== null`);
			await gateFrames(w.page, "@earendil-works/p4-things.locate");
			await browser.click(pick);
			await gatedFrames(w.page);
			const [lookup] = await heldFrames(w.page);
			if (lookup?.kind !== "hold") throw new Error("the gate holds no Locate hold first");
			await browser.back();
			await browser.wait(`document.querySelector("[data-coding-drawer]") === null`);
			assert.equal(await browser.evaluate("location.pathname + location.search"), start);
			await releaseFrames(w.page);
			await eventually(
				() => sentFrames(w.page),
				(sent) => sent.some((frame) => frame.kind === "release" && frame.id === lookup.id),
			);
			await frames(browser);
			assert.equal(await browser.evaluate("location.pathname + location.search"), start);
		} finally {
			await w.close();
		}
	});
});
