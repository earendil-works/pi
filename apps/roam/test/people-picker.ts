// Reads the real people picker for a test's held workspace without exporting its contract to plugins.

import { type Ctx, type PiRoamPrincipal, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { PickerList } from "../src/things/lists.ts";

/** Follows Share's picker in the caller's context, optionally waiting for a named row. */
export async function peoplePickerRows(workspace: WorkspaceId, name: string | undefined, ctx: Ctx<PiRoamPrincipal>) {
	const { list } = await ctx.get(PickerList, { workspace, purpose: "people" });
	return (
		await until(
			list,
			({ rows }) => name === undefined || rows.some((row) => row.name === name),
			within("Share picker", ctx),
		)
	).rows;
}
