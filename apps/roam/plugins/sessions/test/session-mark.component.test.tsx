// A session row's status mark (`session-mark.tsx`, `SessionMark`; target §20) in a page, in a Selection's rows
// and a level's children as a sidebar draws them (the token per row): each status drawn (failed before working,
// working before unread, unread, idle as an empty slot), named by its status for assistive technology, a failure's
// reason in words, never its code, as its name and its tooltip under a pointer, nothing interactive in it; the reader's read mark set to the
// newest answer turns unread to idle live; a token per row draws at its row's first render, waiting on no read of the
// components' registry however many rows come. Its look at both widths, light and dark, and the tooltip under a real
// pointer: `session-mark.test.ts`, in a browser.

// roam-test: plugins test/plugins/session-marks-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Attention, Host, PiRoamPrincipal, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { Children, Sessions } from "../../../test/plugins/session-marks-probe/web.tsx";
import { BY, type Tree, worldPage } from "../../../test/world-page.tsx";
import { ReadAt, ROOT_MAIN, type SessionSummary, SessionWorkspace } from "../contract.ts";
import { SessionMark } from "../contract.web.ts";
import { SessionMarkView } from "../session-mark.tsx";

/** A session in Team with its facts and summary, and the page's person's read mark on it (none: never read). */
async function session(
	{ team, place, things, person }: Tree,
	name: string,
	{ attention, summary, read }: { attention: Attention; summary: SessionSummary; read?: number },
): Promise<WorkspaceId> {
	const row = await place(name, team, SessionWorkspace);
	await things.setFacts({ row, kind: SessionWorkspace.name, attention, summary, touchedAt: ids.epochMs(1) });
	if (read !== undefined)
		await things.setMark({ person, workspace: row, row, mark: ReadAt.name, value: ids.epochMs(read) });
	return row;
}

/** Pi > Team > the five sessions, one per status (failed with and without a reason). */
function opened() {
	return worldPage({ builtIns: [], components: [componentOf(SessionMark, SessionMarkView)] }, async (tree) => ({
		failed: await session(tree, "Failed", {
			attention: "failed",
			summary: {
				run: "failed",
				reason: "model_error",
				busy: 0,
				answeredAt: ids.epochMs(1200),
				main: ROOT_MAIN,
			},
			read: 900,
		}),
		// Failed comes before unread; without a reason it is named by its status alone.
		failedUnread: await session(tree, "Failed unread", {
			attention: "failed",
			summary: { run: "failed", busy: 0, answeredAt: ids.epochMs(1200), main: ROOT_MAIN },
			read: 900,
		}),
		unread: await session(tree, "Unread", {
			attention: "none",
			summary: { run: "idle", busy: 0, answeredAt: ids.epochMs(1200), main: ROOT_MAIN },
			read: 900,
		}),
		// Working comes before unread: a run under way, its reader behind what it answered before.
		working: await session(tree, "Working", {
			attention: "working",
			summary: { run: "busy", busy: 1, answeredAt: ids.epochMs(1200), main: ROOT_MAIN },
			read: 900,
		}),
		idle: await session(tree, "Idle", {
			attention: "none",
			summary: { run: "idle", busy: 0, answeredAt: ids.epochMs(1200), main: ROOT_MAIN },
		}),
	}));
}

/** The mark drawn in row `id` of list `list`: its status and accessible name (`null`: none), hidden or not. */
function markIn(list: string, id: string): { status: string; name: string | null; hidden: boolean } | undefined {
	const mark = document.querySelector<HTMLElement>(`[data-rows="${list}"] [data-row="${id}"] [data-session-mark]`);
	if (mark === null) return undefined;
	return {
		status: mark.dataset.sessionMark ?? "",
		name: mark.getAttribute("aria-label"),
		hidden: mark.getAttribute("aria-hidden") === "true",
	};
}

/** Counts `host`'s reads of the components' registry from now on. */
function countReads(host: Host<PiRoamPrincipal>): { readonly reads: number } {
	const counted = { reads: 0 };
	const registry = host.registry.bind(host);
	host.registry = ((type: unknown, ctx: Parameters<typeof registry>[1]) => {
		if (type === Components) counted.reads += 1;
		// Every registry passes through unchanged; only the count is the wrapper's.
		return registry(type as Parameters<typeof registry>[0], ctx);
	}) as typeof host.registry;
	return counted;
}

describe("a session row's status mark", () => {
	it("says each reason a run fails for in words, and a list's own reason as given", async () => {
		const reasons = {
			model_error: "The model's answer failed",
			no_model: "No model available",
			reset: "Its context was cleared before it answered",
			faulted: "An internal error ended it",
			orphaned: "Couldn't be continued",
			interrupted: "Interrupted while the model answered",
			restart_limit: "Interrupted too often",
			nothing_to_answer: "Nothing to answer",
			turn_limit: "Reached its turn limit",
			"The disk is full": "The disk is full",
		};
		const page = await componentPage({ builtIns: [] });
		page.render(
			Object.keys(reasons).map((reason) => <SessionMarkView key={reason} reason={reason} status="failed" />),
		);
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll("[data-session-mark]")].map((mark) => mark.getAttribute("aria-label")),
				Object.values(reasons).map((words) => `Failed: ${words}`),
			),
		);
	});

	it("draws each status in a Selection and a level, named; a failure's reason as its tooltip; read turns it idle", async () => {
		const { page, failed, failedUnread, unread, working, idle } = await opened();
		page.render(
			<main data-marks>
				<Sessions w={page.team} />
				<Children w={page.team} />
			</main>,
		);
		const expected = [
			[failed, { status: "failed", name: "Failed: The model's answer failed", hidden: false }],
			[failedUnread, { status: "failed", name: "Failed", hidden: false }],
			[unread, { status: "unread", name: "Unread", hidden: false }],
			[working, { status: "working", name: "Working", hidden: false }],
			[idle, { status: "idle", name: null, hidden: true }],
		] as const;
		for (const list of ["selection", "children"]) {
			await waitFor(() => assert.ok(markIn(list, idle) !== undefined, `${list} drawn`));
			for (const [id, mark] of expected) assert.deepEqual(markIn(list, id), mark, `${list}: ${id}`);
		}
		await page.loaded();
		// Nothing in a mark is interactive (a row may be one button with the mark inside): no focus stop, no button.
		assert.ok(
			document.querySelector("[data-marks] [tabindex], [data-marks] button") === null,
			"no focus stop in a mark",
		);
		// The failure's reason as the mark's tooltip under a resting pointer.
		await page.user.hover(
			document.querySelector(`[data-rows="selection"] [data-row="${failed}"] [data-session-mark]`)!,
		);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-session-mark-reason]")?.textContent, "The model's answer failed"),
		);
		// Read up to the newest answer: unread turns idle, live, in both lists.
		await page.things.setMark({
			person: page.person,
			workspace: unread,
			row: unread,
			mark: ReadAt.name,
			value: ids.epochMs(1200),
		});
		await waitFor(() => {
			assert.equal(markIn("selection", unread)?.status, "idle");
			assert.equal(markIn("children", unread)?.status, "idle");
		});
	});

	it("draws a token per row at the row's first render, waiting on no read of the components' registry", async () => {
		const { page, working } = await opened();
		const counted = countReads(page.host);
		page.render(<Sessions w={page.team} />);
		await waitFor(() => assert.ok(markIn("selection", working) !== undefined));
		const more: WorkspaceId[] = [];
		for (let at = 0; at < 3; at++)
			more.push(
				await page.things.makeWorkspace({
					workspace: page.team,
					kind: SessionWorkspace.name,
					name: `More ${at}`,
					input: {},
					by: BY,
				}),
			);
		await waitFor(() => assert.ok(more.every((id) => markIn("selection", id) !== undefined)));
		await page.loaded();
		// Each row's token read the registry the page has already, in its first render: no asynchronous read.
		assert.equal(counted.reads, 0);
	});
});
