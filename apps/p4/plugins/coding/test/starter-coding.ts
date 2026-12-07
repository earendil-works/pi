// The Coding a fresh Pi comes with (`starter.ts`), as the tests find it: the one Coding right below Pi, once the
// coding plugin's starter pass made it (its own start, asynchronous to the test's).

import type { Context, Reference, WorkspaceId } from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import type { ThingsStore } from "../../things/contract.server.ts";
import { Coding } from "../contract.ts";

/** The Codings right below `pi`, as the store has them (live and archived). */
export async function codingsIn(
	store: Reference<typeof ThingsStore>,
	pi: WorkspaceId,
	context: Context,
): Promise<readonly WorkspaceId[]> {
	const { items } = await store.workspaces.children.page({ parent: pi }, 100, context);
	return items.filter((row) => row.kind === Coding.name).map((row) => row.workspace);
}

/** The Coding the starter pass made in `pi`, once it is there. */
export async function starterCoding(
	store: Reference<typeof ThingsStore>,
	pi: WorkspaceId,
	context: Context,
): Promise<WorkspaceId> {
	const [coding] = await eventually(
		() => codingsIn(store, pi, context),
		(codings) => codings.length > 0,
	);
	return coding!;
}
