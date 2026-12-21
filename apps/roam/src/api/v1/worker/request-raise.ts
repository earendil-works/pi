// Typed request raises from an executing harness tool or a tool hook, using Durable's invocation rather than model
// arguments; and the signal a `notice: false` request's settlement wakes the raising task with (a gate's parked call).

import { forbidden, obj, opt, type Static } from "@earendil-works/chord";
import { type Context, createContextKey, withContextValue } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import { defineSignal, type ToolExecutionApi } from "@earendil-works/pi-durable";
import {
	RequestValue,
	type SessionRequestReceipt,
	SessionRequestWrites,
	SettlementStatus,
} from "../../../things/request-contract.ts";
import type { RequestType } from "../../../things/request-type.ts";
import type { PersonId, WorkspaceId } from "../shared/ids.ts";
import { chord } from "./chord-scope.ts";

// There is one key per worker, shared by the harness and separately bundled tools.
const Invocation = createContextKey<{
	readonly origin: { readonly conversation: string; readonly toolCall: string };
	readonly invocation: string;
}>("pi.harness.request-invocation");

/**
 * Harness adapter for trusted worker code. Binds Durable's active tool invocation, not a server attestation: an
 * executing tool's `api`, or a `beforeTool` hook's (`{ conversationId: api.conversationId, callId: call.id, taskId:
 * api.taskId }`: the call it gates).
 */
export function withRequestInvocation(
	api: Pick<ToolExecutionApi, "conversationId" | "callId" | "taskId">,
	context: Context,
): Context {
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

const RequestSettledSchema = obj({ status: SettlementStatus, result: opt(RequestValue) });

/**
 * A `notice: false` request's settlement, delivered to the task that raised it under the request's id: how it settled,
 * and a resolved one's result. A gate parks its call on `RequestSettled.key(request)` and reads it with
 * `api.readSignal(RequestSettled, request, context)` on its next pass.
 */
export const RequestSettled = defineSignal({
	name: "pi.things.request-settled",
	version: 1,
	schema: RequestSettledSchema,
});

/** What `RequestSettled` carries: how the request settled, and a resolved one's result. */
export type RequestSettledValue = Static<typeof RequestSettledSchema>;
