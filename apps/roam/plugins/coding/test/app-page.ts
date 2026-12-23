// What the coding app's component tests do and read in its page (`test/coding-page.tsx`), as a person does: the rail's
// drawer on a phone, a pick from the session area's "+" menu; the address of a path of places, and where in the history
// the page is; and Pi's coding tools, the thing every server has there.

import { idOf, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { present, type Tree } from "../../../test/world-page.tsx";

/** The address of `path`, Pi down to its workspace, `rest` after it (a thing, a piece, a query). */
export const pathTo = (path: readonly string[], rest = ""): string => `/w/${path.join("/")}${rest}`;

/** `address` with its piece `piece` (none: as it is). */
export const pieceAt = (address: string, piece: readonly string[]): string =>
	piece.length === 0 ? address : address.replace("?", `/-/${piece.join("/")}?`);

/** The place of the page's entry in its history: one more with each step. */
export const step = (): number => navigation.currentEntry!.index;

/** Presses what `selector` finds, once there and the page has all it asked for: what still arrives moves what is there. */
export async function press(page: ComponentPage, selector: string): Promise<void> {
	await present(selector);
	await page.loaded();
	await page.user.click(await present(selector));
}

/** The rail, its drawer opened for it on a phone (a desktop's shows already). */
export async function openRail(page: ComponentPage, viewport: Viewport): Promise<void> {
	if (viewport.phone) {
		await press(page, "[data-coding-rail-open]");
		await present("[data-coding-drawer] [data-coding-rail]");
	}
	await page.loaded();
}

/**
 * Picks side entry `part` from a "+" menu of the session's area: the one `add` finds, by default the first (on a
 * desktop the first group's, on a phone the strip's chip), once drawn.
 */
export async function addView(page: ComponentPage, part: string, add = "[data-coding-add]"): Promise<void> {
	await press(page, add);
	await press(page, `[data-coding-add-menu] [data-coding-add-item='${part}']`);
}

/** Pi's coding tools, a thing living in Pi that every place below uses. */
export async function piTools(things: Tree["things"], pi: WorkspaceId): Promise<ThingId> {
	for (const place of await things.placesIn(pi)) {
		const tools = idOf(CodingToolsKind, place);
		if (tools !== undefined) return tools;
	}
	throw new Error("Pi has no coding tools");
}
