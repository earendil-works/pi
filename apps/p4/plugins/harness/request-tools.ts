// Session-scoped question tools. A request returns a receipt immediately; its reply is delivered separately.

import {
	agentTool,
	arr,
	bool,
	described,
	int,
	invalid,
	obj,
	opt,
	PersonId,
	QuestionFields,
	type RequestId,
	type SessionId,
	SessionRequestPage,
	SessionRequestReceipt,
	SessionRequestRow,
	SessionRequests,
	SessionRequestWrites,
	str,
	union,
	Workspace,
} from "@earendil-works/p4/v1";
import { chord } from "@earendil-works/p4/v1/worker";
import { conversationKey } from "./contract.ts";
import { answered, defineTool } from "./harness-part.ts";

const Request = described(str<RequestId>(), "The request id returned by ask or requests.");

/** Tools for asking a question, checking its status and withdrawing a pending question in `session`. */
export function requestTools(session: SessionId) {
	return [askTool(session), requestsTool(session), withdrawTool(session)];
}

function askTool(session: SessionId) {
	return defineTool({
		name: agentTool(Workspace.name, "ask"),
		description:
			"Asks a person a question in this session. Returns a receipt immediately. You can continue working while the request is open. " +
			"An answer comes to this conversation and is visible to anyone who can read it.",
		parameters: obj({
			...QuestionFields,
			why: opt(described(str({ max: 4000 }), "Context that helps the person understand why you are asking.")),
			to: opt(
				described(arr(PersonId), "Eligible people in this session to ask. Omit to use the session's recipients."),
			),
		}),
		structuredOutputSchema: SessionRequestReceipt,
		execute: async ({ why, to, ...input }, api, context) =>
			answered(
				await chord(async (ctx) => {
					const writes = await ctx.get(SessionRequestWrites, { session });
					return writes.raise(
						{
							input,
							why: why ?? "",
							...(to === undefined ? {} : { to }),
							origin: { conversation: conversationKey(api.conversationId), toolCall: api.callId },
							invocation: String(api.taskId),
						},
						ctx,
					);
				}, context),
			),
	});
}

function requestsTool(session: SessionId) {
	return defineTool({
		name: agentTool(Workspace.name, "requests"),
		description:
			"Lists requests this session raised, or reads one by id. Returns request ids, types, statuses and dates.",
		parameters: obj({
			request: opt(Request),
			closed: opt(described(bool(), "List settled requests when true. Otherwise list open requests.")),
			after: opt(described(str({ max: 1024 }), "The previous page's `next` cursor for the same section.")),
			limit: opt(described(int({ min: 1, max: 100 }), "Maximum rows to return, 20 by default.")),
		}),
		structuredOutputSchema: union([SessionRequestRow, SessionRequestPage]),
		replay: "safe",
		execute: async ({ request, closed, after, limit }, _api, context) => {
			if (request !== undefined && (closed !== undefined || after !== undefined || limit !== undefined)) {
				throw invalid("args", "Pass either a request id or paging options.");
			}
			return answered(
				await chord(async (ctx) => {
					const requests = await ctx.get(SessionRequests, { session });
					if (request !== undefined) return requests.read({ request }, ctx);
					return requests.page(
						{ closed: closed ?? false, limit: limit ?? 20, ...(after === undefined ? {} : { after }) },
						ctx,
					);
				}, context),
			);
		},
	});
}

function withdrawTool(session: SessionId) {
	return defineTool({
		name: agentTool(Workspace.name, "withdraw"),
		description: "Closes a question this session raised if it is still open. Returns the current status.",
		parameters: obj({ request: Request }),
		structuredOutputSchema: SessionRequestReceipt,
		execute: async ({ request }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await ctx.get(SessionRequestWrites, { session })).withdraw({ request }, ctx),
					context,
				),
			),
	});
}
