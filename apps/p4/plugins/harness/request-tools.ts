// Session-scoped requests. Tools return a receipt immediately; their replies are delivered separately.

import {
	agentTool,
	arr,
	bool,
	described,
	int,
	invalid,
	KindName,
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
	Workspace,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { AskRole, chord, RoleRequestWhy, raiseAsAgents, ThingRequest } from "@earendil-works/p4/v1/worker";
import { answered, defineTool } from "./harness-part.ts";

const Request = described(str<RequestId>(), "The request id returned by a request tool or `requests`.");

/** Ask a person for a decision, then read or withdraw requests raised by this session. */
export function requestTools(session: SessionId) {
	return [askTool(), askRoleTool(), requestThingTool(), requestsTool(session), withdrawTool(session)];
}

function askTool() {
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
		execute: async ({ why, to, ...input }, _api, context) =>
			answered(
				await raiseAsAgents(Question, { input, why: why ?? "", ...(to === undefined ? {} : { to }) }, context),
			),
	});
}

function askRoleTool() {
	return defineTool({
		name: agentTool(Workspace.name, "ask_role"),
		description:
			"Asks the Admins of a workspace above this session to give its agents a role there. Returns immediately; " +
			"no authority changes until a person approves. Approval makes the session Private. " +
			"A pending ask for the same workspace and role is reused.",
		parameters: obj({
			workspace: described(WorkspaceId, "An ancestor's `workspace` from `workspaces`, strictly above this session."),
			role: described(Rung, "The role you need. Ask for the least privilege required."),
			why: described(RoleRequestWhy, "What you need the role for, so a person can judge the grant."),
		}),
		structuredOutputSchema: SessionRequestReceipt,
		execute: async ({ workspace, role, why }, _api, context) =>
			answered(await raiseAsAgents(AskRole, { workspace, input: { role }, why }, context)),
	});
}

function requestThingTool() {
	return defineTool({
		name: agentTool(Workspace.name, "request"),
		description:
			"Asks a person who can make a thing in a workspace to make one for you, for example when it needs their " +
			"sign-in. Returns immediately. The person chooses the name and supplies the Make form; don't ask for " +
			"credentials in the request. After approval, list things you can access with `things`.",
		parameters: obj({
			kind: described(KindName, "The kind or interface name of the thing you need."),
			workspace: opt(described(WorkspaceId, "A `workspaces` row's `workspace`. Defaults to this session.")),
			why: described(str({ max: 4000 }), "Why you need the thing."),
		}),
		structuredOutputSchema: SessionRequestReceipt,
		execute: async ({ kind, workspace, why }, _api, context) =>
			answered(await raiseAsAgents(ThingRequest, { workspace, input: { kind }, why }, context)),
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
