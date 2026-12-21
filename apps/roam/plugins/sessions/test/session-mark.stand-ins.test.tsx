// A session row's status mark (`session-mark.tsx`, `SessionMark`; target §20) on page stand-ins, in a Selection's rows
// and a level's children as a sidebar draws them (the token per row): each status drawn (failed before working,
// working before unread, unread, idle as an empty slot), named by its status for assistive technology, a failure's
// reason as its name and its tooltip under a pointer, nothing interactive in it; the reader's read mark set to the
// newest answer turns unread to idle live; a token per row draws at its row's first render, waiting on no read of the
// components' registry however many rows come. Its look at both widths, light and dark, and the tooltip under a real
// pointer: `session-mark.test.ts`, in a browser.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Attention,
	BACKGROUND_CONTEXT as context,
	type Host,
	type PiRoamPrincipal,
	plugin,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { Components, componentOf, useSelection, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { ReadAt, ROOT_MAIN, type SessionSummary, SessionWorkspace } from "../contract.ts";
import { markOf, reasonOf, SessionMark } from "../contract.web.ts";
import { SessionMarkView } from "../session-mark.tsx";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const [failed, failedUnread, unread, working, idle] = ["failed", "failed-unread", "unread", "working", "idle"].map(
	(id) => ids.workspace(id),
) as [WorkspaceId, WorkspaceId, WorkspaceId, WorkspaceId, WorkspaceId];

/** The sessions of the Selection the sidebar lists, every session below its workspace by name. */
const AllSessions = plugin("acme.marks").selection("all", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});

/** A session in Team with its facts and summary, and the page's person's read mark on it (none: never read). */
function session(
	workspace: WorkspaceId,
	name: string,
	{ attention, summary, read }: { attention: Attention; summary: SessionSummary; read?: number },
): StandInPlace {
	return {
		workspace,
		kind: SessionWorkspace.name,
		name,
		facts: { touchedAt: ids.epochMs(1), attention, summary },
		...(read === undefined ? {} : { marks: { [ReadAt.name]: read } }),
	};
}

/** Pi > Team > the five sessions, one per status (failed with and without a reason). */
const TREE: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [
		{
			workspace: team,
			kind: ids.kind("pi.test-places.place"),
			name: "Team",
			children: [
				session(failed, "Failed", {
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
				session(failedUnread, "Failed unread", {
					attention: "failed",
					summary: { run: "failed", busy: 0, answeredAt: ids.epochMs(1200), main: ROOT_MAIN },
					read: 900,
				}),
				session(unread, "Unread", {
					attention: "none",
					summary: { run: "idle", busy: 0, answeredAt: ids.epochMs(1200), main: ROOT_MAIN },
					read: 900,
				}),
				// Working comes before unread: a run under way, its reader behind what it answered before.
				session(working, "Working", {
					attention: "working",
					summary: { run: "busy", busy: 1, answeredAt: ids.epochMs(1200), main: ROOT_MAIN },
					read: 900,
				}),
				session(idle, "Idle", {
					attention: "none",
					summary: { run: "idle", busy: 0, answeredAt: ids.epochMs(1200), main: ROOT_MAIN },
				}),
			],
		},
	],
};

/** The Selection's rows under Team, each with its mark. */
function Sessions() {
	const rows = useSelection(AllSessions, { workspace: team });
	if (rows.kind !== "ready") return null;
	return (
		<ul data-rows="selection">
			{rows.rows.map((row) => (
				<li key={row.row} data-row={row.row}>
					<SessionMark reason={reasonOf(row)} status={markOf(row)} />
					<span>{row.name}</span>
				</li>
			))}
		</ul>
	);
}

const CHILDREN = ["children"] as const;

/** Team's present children, each with its mark. */
function Children() {
	const held = useWorkspace(team, CHILDREN);
	if (held.kind !== "ready") return null;
	const { children } = held.held.data;
	return (
		<ul data-rows="children">
			{children.rows.map((child) =>
				child.presence.kind === "present" ? (
					<li key={child.workspace} data-row={child.workspace}>
						<SessionMark reason={reasonOf(child.presence)} status={markOf(child.presence)} />
						<span>{child.name}</span>
					</li>
				) : null,
			)}
		</ul>
	);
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
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns(
			{
				tree: TREE,
				selections: [
					{ selection: AllSessions, workspace: team, rows: [failed, failedUnread, idle, unread, working] },
				],
				components: [componentOf(SessionMark, SessionMarkView)],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("draws each status in a Selection and a level, named; a failure's reason as its tooltip; read turns it idle", async () => {
		page.render(
			<main data-marks>
				<Sessions />
				<Children />
			</main>,
		);
		const expected = [
			[failed, { status: "failed", name: "Failed: model_error", hidden: false }],
			[failedUnread, { status: "failed", name: "Failed", hidden: false }],
			[unread, { status: "unread", name: "Unread", hidden: false }],
			[working, { status: "working", name: "Working", hidden: false }],
			[idle, { status: "idle", name: null, hidden: true }],
		] as const;
		for (const list of ["selection", "children"]) {
			await waitFor(() => assert.ok(markIn(list, idle) !== undefined, `${list} drawn`));
			for (const [id, mark] of expected) assert.deepEqual(markIn(list, id), mark, `${list}: ${id}`);
		}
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
			assert.equal(document.querySelector("[data-session-mark-reason]")?.textContent, "model_error"),
		);
		// Read up to the newest answer: unread turns idle, live, in both lists.
		page.behavior.setMark(unread, ReadAt.name, 1200);
		await waitFor(() => {
			assert.equal(markIn("selection", unread)?.status, "idle");
			assert.equal(markIn("children", unread)?.status, "idle");
		});
		assert.deepEqual(page.errors, []);
	});

	it("draws a token per row at the row's first render, waiting on no read of the components' registry", async () => {
		const counted = countReads(page.host);
		page.render(<Sessions />);
		await waitFor(() => assert.ok(markIn("selection", working) !== undefined));
		const more = ["s2", "s3", "s4"].map((id) => ids.workspace(id));
		for (const [at, id] of more.entries()) {
			page.behavior.addChild(team, { workspace: id, kind: SessionWorkspace.name, name: `More ${at}` });
		}
		page.behavior.setRows(AllSessions, team, [failed, failedUnread, idle, unread, working, ...more]);
		await waitFor(() => assert.ok(more.every((id) => markIn("selection", id) !== undefined)));
		// Each row's token read the registry the page has already, in its first render: no asynchronous read.
		assert.equal(counted.reads, 0);
		assert.deepEqual(page.errors, []);
	});
});
