// Someone else changing a thing while a component test's page shows it: the machine's owner, on another host of theirs than
// the page, so the page's own calls (`page.calls.log`) stay the page's.

import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThingKinds } from "@earendil-works/pi-roam/v1/server";
import { owner } from "@earendil-works/pi-roam/v1/testing";
import { caseServer } from "./case-server.ts";

/** Calls `method` of thing `thing` (a `kind` reached at `workspace`) with `args` as the machine's owner; its answer. */
export async function ownerCalls(
	kind: KindName,
	thing: { readonly workspace: WorkspaceId; readonly thing: ThingId },
	method: string,
	args: object,
): Promise<unknown> {
	const server = caseServer();
	const { value: kinds } = await server.host.registry(ThingKinds, context);
	const { contract } = kinds.get(kind)!.value;
	return server.host.root(
		async (ctx) => {
			// SAFETY: the kind's own contract, each of whose methods takes its arguments and the context.
			const held = (await ctx.get(contract, thing)) as unknown as Record<
				string,
				(args: object, ctx: unknown) => Promise<unknown>
			>;
			return held[method]!(args, ctx);
		},
		context,
		{ principal: await owner(server, context) },
	);
}
