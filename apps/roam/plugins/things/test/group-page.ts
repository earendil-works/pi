// The group page's browser tests' helpers (`group-view.test.ts`, `group-members.test.ts`): Kids with Leo in it, a
// member's sheet opened and closed.

import type { GroupId, PersonId } from "@earendil-works/pi-roam/v1";
import { ids, type PageWorld } from "@earendil-works/pi-roam/v1/testing";

/**
 * Kids put into `workspace` (Team by default; owners manage it), Leo in it by hand and through a provider and put in
 * nowhere himself: their idList.
 */
export async function withKids(
	w: PageWorld,
	workspace = w.team,
): Promise<{ readonly kids: GroupId; readonly leo: PersonId }> {
	const kids = await w.group("Kids", workspace);
	// Leo is here through Kids alone (no row of his own in Team): what a group's members mostly are.
	const leo = await w.store((store, ctx) => store.createPerson({ name: "Leo", madeBy: { kind: "manual" } }, ctx));
	await w.store((store, ctx) =>
		store.addToGroup({ group: ids.group(kids), person: leo, source: { kind: "manual" } }, ctx),
	);
	await w.store((store, ctx) =>
		store.addToGroup(
			{
				group: ids.group(kids),
				person: leo,
				source: { kind: "plugin", plugin: ids.plugin("pi.sign-in"), name: "radius" },
			},
			ctx,
		),
	);
	return { kids: ids.group(kids), leo };
}

/** Opens member `person`'s sheet (a tap on their row) and waits for it. */
export async function memberSheet(w: PageWorld, person: string): Promise<void> {
	await w.page.browser.click(`[data-things-member="${person}"]`);
	await w.shows(`[data-things-member-sheet="${person}"]`);
}

/** Closes the open sheet with Escape and waits until it is gone. */
export async function closeSheet(w: PageWorld): Promise<void> {
	await w.page.browser.escape();
	await w.page.browser.wait(`document.querySelector("[data-things-member-sheet]") === null`);
}
