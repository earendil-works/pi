// Session-scoped requests. Tools return a receipt immediately; their replies are delivered separately.

import {
	agentTool,
	arr,
	bool,
	described,
	int,
	invalid,
	KindName,
	kindOfAgent,
	map,
	obj,
	opt,
	PersonId,
	Question,
	QuestionFields,
	type RequestId,
	Rung,
	type SessionId,
	SessionRequestPage,
	SessionRequestReceipt,
	SessionRequestRow,
	SessionRequests,
	SessionRequestWrites,
	str,
	union,
	unknown,
	Workspace,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { AskRole, chord, RoleRequestWhy, raiseAsAgents, ThingRequest } from "@earendil-works/p4/v1/worker";
import { answered, defineTool } from "./harness-part.ts";

const Request = described(str<RequestId>(), "The request id returned by a request tool or `requests`.");

/** Ask a person for a decision, then read or withdraw requests raised by this session. */
export function requestTools(session: SessionId) {
	return [
		askTool(),
		askRoleTool(),
		requestThingTool(),
		requestSchemaTool(session),
		requestsTool(session),
		withdrawTool(session),
	];
}

function askTool() {
	return defineTool({
		name: agentTool(Workspace.name, "ask"),
		description:
			"Asks people in this session a question. Returns a receipt immediately. You can continue working while the request is open. " +
			"An answer comes to this conversation and is visible to anyone who can read it.",
		parameters: obj({
			...QuestionFields,
			why: opt(described(str({ max: 4000 }), "Context that helps the person understand why you are asking.")),
			to: opt(
				described(arr(PersonId), "Eligible people in this session to ask. Omit to use the session's recipients."),
			),
		}),
		structuredOutputSchema: SessionRequestReceipt,
		execute: async ({ why, to, ...input }, _api, context) =>
			answered(
				await raiseAsAgents(Question, { input, why: why ?? "", ...(to === undefined ? {} : { to }) }, context),
			),
	});
}

function askRoleTool() {
	return defineTool({
		name: agentTool(Workspace.name, "ask-role"),
		description:
			"Asks the Admins of a workspace above this session to set its agents' role there, even if they already hold " +
			"that role or a higher one. The request is itself the question to them: a card they approve or decline, " +
			"and no authority changes until they approve. Returns immediately; their answer comes to this conversation " +
			"as a message: end your turn rather than waiting for it. A new or " +
			"changed grant makes the session Private. A pending ask for the same workspace and role is reused.",
		parameters: obj({
			workspace: described(WorkspaceId, "An ancestor's `workspace` from `workspaces`, strictly above this session."),
			role: described(Rung, "The role the session's agents should have there."),
			why: described(RoleRequestWhy, "Why the session's agents should have that role there."),
		}),
		structuredOutputSchema: SessionRequestReceipt,
		execute: async ({ workspace, role, why }, _api, context) =>
			answered(await raiseAsAgents(AskRole, { workspace, input: { role }, why }, context)),
	});
}

const RequestedKind = described(KindName, "The kind or interface name of the thing you need.");

function requestSchemaTool(session: SessionId) {
	return defineTool({
		name: agentTool(Workspace.name, "request-schema"),
		description:
			`Returns the JSON Schema of \`prefill\` for ${agentTool(Workspace.name, "request")} with this \`kind\`. ` +
			"An interface accepts only a suggested name.",
		parameters: obj({ kind: RequestedKind }),
		structuredOutputSchema: map(unknown()),
		replay: "safe",
		execute: async ({ kind }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const requests = await ctx.get(SessionRequests, { session });
					return requests.requestSchema({ kind: kindOfAgent(kind) ?? kind }, ctx);
				}, context),
			),
	});
}

function requestThingTool() {
	return defineTool({
		name: agentTool(Workspace.name, "request"),
		description:
			"Asks a person who can make a thing in a workspace to make one for you, for example when it needs their " +
			`sign-in. Call ${agentTool(Workspace.name, "request-schema")} first and prefill the name and known public ` +
			"settings for the person to review. " +
			"Never include credentials, sign-in handles or secrets. Returns immediately. After approval, check `things`.",
		parameters: obj({
			kind: RequestedKind,
			prefill: opt(
				described(ThingRequest.prefill, "Editable suggestions matching `request_schema`. Omit unknown fields."),
			),
			workspace: opt(described(WorkspaceId, "A `workspaces` row's `workspace`. Defaults to this session.")),
			why: described(str({ max: 4000 }), "Why you need the thing."),
		}),
		structuredOutputSchema: SessionRequestReceipt,
		execute: async ({ kind, workspace, why, ...suggestions }, _api, context) =>
			answered(
				await raiseAsAgents(
					ThingRequest,
					{ workspace, input: { kind: kindOfAgent(kind) ?? kind, ...suggestions }, why },
					context,
				),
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
		description: "Closes a request this session raised if it is still open. Returns the current status.",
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
