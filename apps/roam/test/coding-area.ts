// The session area's page tests' world and tools (`session-area.test.ts` on a desktop, `session-strip.test.ts` on a
// phone): the coding world with `test/plugins/coding-side`'s entries and cards, its page recording history; documents
// made in Deploy fix; an entry the owner's single-file plugin adds and removes; the addresses, the history moves, the area's
// groups and waits; the stored area's record.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import type { OpenedPage, Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type CodingWorld, codingWorld } from "./coding-world.ts";
import { type HistoryMove, historyMoves, pathTo, recordHistory } from "./page-tools.ts";
import { TranscriptAnswer } from "./plugins/transcript-answer/contract.ts";
import { pluginFile } from "./support.ts";
import { BY } from "./things/kind-server.ts";

/** The side entries and the card that opens one. */
export const SIDE = "test/plugins/coding-side";
/** Writes a finished tool call into a session's conversation. */
export const ANSWER = "test/plugins/transcript-answer";
/** The entries' parts. */
export const NOTES = "roam-test-coding-side.notes";
export const OTHER = "roam-test-coding-side.other";
export const GONE = "gone-side.pane";

/** A side entry, as the owner's single-file plugin a case writes and removes (titled with a built-in's text). */
export const GONE_PLUGIN = `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { DescriptionIcon, plugin } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
const GONE = plugin("gone-side").sidePart<undefined>("pane");
export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: GONE,
			title: { namespace: "pi.transcript", key: "sessionView", params: [] },
			icon: DescriptionIcon,
			component: () => <div data-side-entry="gone" />,
		}),
	]);
});
`;

/** The address of `path` in the coding app with its piece `piece` (none: no piece). */
export function address(
	path: readonly WorkspaceId[],
	piece: readonly string[] = [],
	choice = "?app=pi.coding.app",
): string {
	return pathTo(path, `${piece.length === 0 ? "" : `/-/${piece.join("/")}`}${choice}`);
}

/** Asserts the page's history calls since `since` are `calls`; answers how many there are so far. */
export async function moved(
	page: OpenedPage,
	since: number,
	calls: readonly HistoryMove[],
	flow: string,
): Promise<number> {
	const moves = await historyMoves(page);
	assert.deepEqual(moves.slice(since), calls, flow);
	return moves.length;
}

/** Whether the first element `selector` matches is visible (not merely in the DOM). */
export function visible(page: OpenedPage, selector: string): Promise<boolean> {
	return page.browser.evaluate(
		`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
	);
}

/** Waits until the session's area is drawn for good (its panes laid out), so a click lands on what it aims at. */
export function settledArea(page: OpenedPage): Promise<void> {
	return page.browser.settled("[data-coding-area]");
}

/** The shares of the area's splits, in document order, as the grid writes them. */
export const SHARES = `[...document.querySelectorAll("[data-coding-area] [data-share]")].map((cell) => cell.dataset.share)`;

/** The area's shares as one text, to tell a resize. */
export const SHARES_TEXT = `${SHARES}.join(" ")`;

/** The number of groups in the session's area (a desktop's panes). */
export function groups(page: OpenedPage): Promise<number> {
	return page.browser.evaluate(`document.querySelectorAll("[data-coding-area] [data-pane-group]").length`);
}

/** The pane id of thing `thing` in the area. */
export function thingPane(thing: ThingId): string {
	return `thing:${thing}`;
}

/** The pane id of side entry `part` in the area. */
export function sidePane(part: string): string {
	return `side:${part}`;
}

/** Makes a document named `name` in Deploy fix: its id. */
export function makeDocument(w: CodingWorld, name: string): Promise<ThingId> {
	return w.store((store, ctx) =>
		store.make({ kind: DocumentKind.name, workspace: w.deployFix, name, input: {}, by: BY }, ctx),
	);
}

/** Writes a finished call of the test cards' tool `tool` with `what` into Deploy fix's conversation. */
export function writeCall(w: CodingWorld, tool: "side_open" | "thing_open", what: string): Promise<void> {
	return w.page.server.host.root(async (ctx) => {
		const answer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
		await answer.call({ tool, what, result: "ok" }, ctx);
	}, context);
}

/** Waits until `selector` matches nothing. */
export function gone(page: OpenedPage, selector: string): Promise<void> {
	return page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);
}

/** The coding world at `viewport` with the side entries, its page recording history, open at Deploy fix's `piece`. */
export async function areaWorld(
	viewport: Viewport,
	piece: (w: CodingWorld) => readonly string[] | Promise<readonly string[]> = () => [],
	options: { readonly plugins?: readonly string[]; readonly scheme?: "light" | "dark" } = {},
): Promise<{ readonly w: CodingWorld; readonly deployFix: readonly WorkspaceId[] }> {
	// Every built-in, the files plugin among them: the session's header holds its Files (where the session works), and
	// a hold of a contract no plugin serves is reported once a case outlasts five seconds.
	const w = await codingWorld(viewport, options.scheme ?? "light", "owner", [
		SIDE,
		ANSWER,
		...(options.plugins ?? []),
	]);
	const deployFix = [w.pi, w.p3, w.deployFix];
	await opened(w, async () => {
		await recordHistory(w.page);
		await w.page.open(address(deployFix, await piece(w)));
		await w.page.browser.wait(`document.querySelector("[data-coding-add]") !== null`);
	});
	return { w, deployFix };
}

/**
 * The coding world at `viewport` with a side entry of the owner's single-file plugin (`GONE_PLUGIN`, at `file`),
 * its page recording history, open at the entry in Deploy fix.
 */
export async function goneWorld(
	viewport: Viewport,
): Promise<{ readonly w: CodingWorld; readonly deployFix: readonly WorkspaceId[]; readonly file: string }> {
	const w = await codingWorld(viewport, "light", "owner");
	const deployFix = [w.pi, w.p3, w.deployFix];
	const file = await pluginFile(w.page.server.userRoot, "gone-side", "web.tsx");
	await opened(w, async () => {
		await mkdir(w.page.server.userRoot, { recursive: true });
		await writeFile(file, GONE_PLUGIN);
		await w.page.server.apply(context);
		await recordHistory(w.page);
		await w.page.open(address(deployFix, ["~side", GONE]));
		await w.page.browser.wait(`document.querySelector("[data-coding-add]") !== null`);
	});
	return { w, deployFix, file };
}

/** Runs a world's `setup`; a failure closes the world's browser and server before it is rethrown. */
async function opened(w: CodingWorld, setup: () => Promise<void>): Promise<void> {
	try {
		await setup();
	} catch (error) {
		await w.close();
		throw error;
	}
}

/** Ends a case: nothing failed on the page or the server. */
export function noErrors(w: CodingWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
}

/** Waits until `check` holds (what the page logs reaches the test as it comes), for at most five seconds. */
export async function eventually(check: () => boolean): Promise<void> {
	for (let tries = 0; tries < 200 && !check(); tries += 1) await new Promise((done) => setTimeout(done, 25));
	assert.ok(check(), "the condition held in time");
}
