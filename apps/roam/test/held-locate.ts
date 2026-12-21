// A `Locate` held back on a test's server, for a page test (a built-in plugin's too) that needs one answer to come
// late while the rest of the page goes on: every World of the test's process holds back the attach of the `Locate`
// answers `matches` takes until `release`, so the page's hold of it stays loading for as long as the case needs, with
// no timing of its own. The servers of `pageWorld` and `testServer` run in the test's process, so their Worlds are
// these.

import { mock } from "node:test";
import type { GroupId, PersonId, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { World } from "../src/things/world.ts";

/** A `Locate`'s source as the World attaches it: where, and which target (`""`: not asked). */
export type HeldLocateSource = {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId | "";
	readonly person: PersonId | "";
	readonly group: GroupId | "";
};

/** A hold on `Locate` answers: `release` lets those held go (and any later one through); `restore` ends the hold. */
export type HeldLocate = { release(): void; restore(): void };

/** Holds back every `Locate` attach whose source `matches` takes, until `release`; `restore` in the case's `finally`. */
export function holdLocate(matches: (source: HeldLocateSource) => boolean): HeldLocate {
	const released = Promise.withResolvers<void>();
	const attach = World.prototype.attachValue;
	const held = mock.method(
		World.prototype,
		"attachValue",
		async function (this: World, ...args: Parameters<typeof attach>) {
			const [source] = args;
			if (source.kind === "locate" && matches(source)) await released.promise;
			return attach.apply(this, args);
		},
	);
	return {
		release: () => released.resolve(),
		restore: () => {
			released.resolve();
			held.mock.restore();
		},
	};
}
