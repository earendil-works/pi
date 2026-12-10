// Pi opening with the coding app (`starter.ts`), as the tests wait for it: the coding plugin's starter pass sets Pi's
// Opens with at its own start, asynchronous to the test's.

import type { Context, OpensWith, Reference, WorkspaceId } from "@earendil-works/p4/v1";
import type { ThingsStore } from "../../../src/things/contract.server.ts";
import { eventually } from "../../../test/until.ts";

/** Pi's Opens with, as the store has it. */
export async function opensWithOf(
	store: Reference<typeof ThingsStore>,
	pi: WorkspaceId,
	context: Context,
): Promise<OpensWith | undefined> {
	return (await store.workspaces.one.page({ workspace: pi }, 1, context)).items[0]?.opensWith;
}

/** Waits until the starter pass made `pi` open with the coding app. */
export async function starterOpensWith(
	store: Reference<typeof ThingsStore>,
	pi: WorkspaceId,
	context: Context,
): Promise<void> {
	await eventually(
		() => opensWithOf(store, pi, context),
		(opensWith) => opensWith?.kind === "app" && opensWith.app === "pi.coding.app",
	);
}
