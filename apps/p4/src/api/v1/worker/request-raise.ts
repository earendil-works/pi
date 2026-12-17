// Typed request raises from an executing harness tool, using Durable's invocation rather than model arguments.

import { forbidden } from "@earendil-works/chord";
import { type Context, createContextKey, withContextValue } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import type { ToolExecutionApi } from "@earendil-works/pi-durable";
import { type SessionRequestReceipt, SessionRequestWrites } from "../../../things/request-contract.ts";
import type { RequestType } from "../../../things/request-type.ts";
import type { PersonId, WorkspaceId } from "../shared/ids.ts";
import { chord } from "./chord-scope.ts";

// There is one key per worker, shared by the harness and separately bundled tools.
const Invocation = createContextKey<{
	readonly origin: { readonly conversation: string; readonly toolCall: string };
	readonly invocation: string;
}>("pi.harness.request-invocation");

/** Harness adapter for trusted worker code. Binds Durable's active tool invocation, not a server attestation. */
export function withRequestInvocation(api: ToolExecutionApi, context: Context): Context {
	return withContextValue(
		Invocation,
		{
			origin: { conversation: String(api.conversationId), toolCall: api.callId },
			invocation: String(api.taskId),
		},
		context,
	);
}

/** Raises a registered, worker-enabled request as the calling session's agents. */
export function raiseAsAgents<I>(
	type: Pick<RequestType<I>, "name" | "input">,
	{
		input,
		why,
		workspace,
		to,
	}: {
		readonly input: NoInfer<I> & JsonValue;
		readonly why: string;
		readonly workspace?: WorkspaceId;
		readonly to?: PersonId[];
	},
	context: Context,
): Promise<SessionRequestReceipt> {
	const invocation = context.value(Invocation);
	if (invocation === undefined) throw forbidden("requests: a raise needs an active harness tool invocation");
	return chord(async (ctx) => {
		const worker = ctx.principal;
		if (worker?.kind !== "worker") throw forbidden("requests: only a session's worker can raise as agents");
		const writes = await ctx.get(SessionRequestWrites, { session: worker.session });
		return writes.raise(
			{
				type: type.name,
				input,
				why,
				...(workspace === undefined ? {} : { workspace }),
				...(to === undefined ? {} : { to }),
				...invocation,
			},
			ctx,
		);
	}, context);
}
