// Picking a destination in `MoveDialog` as a person does, in a browser (the move probe's dialog: things'
// `move-dialog.test.ts`, sessions' `follow-folder.test.ts`): the dialog opens on the moved workspace's parent's level.

import type { PageWorld } from "@earendil-works/pi-roam/v1/testing";

/**
 * Picks a destination in the open dialog: Up `ups` times from the parent's level, into each of `into`'s levels (the
 * destination last), then its Move here once Move is read there.
 */
export async function pickDestination(w: PageWorld, ups: number, into: readonly string[]): Promise<void> {
	for (let up = 0; up < ups; up++) await w.page.browser.click("[data-things-move-up]");
	for (const level of into) await w.page.browser.click(`[data-things-move-into="${level}"]`);
	const to = into.at(-1)!;
	await w.page.browser.wait(`document.querySelector('[data-things-move-here="${to}"]')?.disabled === false`);
	await w.page.browser.click(`[data-things-move-here="${to}"]`);
}
