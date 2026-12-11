// Pi opening with the coding app (`starter.ts`), as the tests wait for it: the coding plugin's starter pass sets Pi's
// Opens with at its own start, asynchronous to the test's.

import type { Context, OpensWith, WorkspaceId } from "@earendil-works/p4/v1";
import type { TestThings } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";

/** Pi's Opens with, as the store has it. */
export async function opensWithOf(
	store: TestThings,
	pi: WorkspaceId,
	context: Context,
): Promise<OpensWith | undefined> {
	return (await store.workspace(pi, context))?.opensWith;
}

/** Waits until the starter pass made `pi` open with the coding app. */
export async function starterOpensWith(store: TestThings, pi: WorkspaceId, context: Context): Promise<void> {
	await eventually(
		() => opensWithOf(store, pi, context),
		(opensWith) => opensWith?.kind === "app" && opensWith.app === "pi.coding.app",
	);
}
