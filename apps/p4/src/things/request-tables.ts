// The things store's request tables.

import { arr, bool, evolveTable, int, json, lit, nul, obj, opt, str, union } from "@earendil-works/chord";
import { EpochMs, PersonId, SessionId, SourceKey, WorkspaceId } from "../api/v1/shared/ids.ts";
import { Source } from "./contract.ts";
import { thingsPlugin } from "./plugin.ts";
import {
	type RequestDeliveryStatus,
	RequestId,
	RequestOrigin,
	RequestOutcome,
	type RequestTallyVisibility,
	RequestValue,
} from "./request-contract.ts";
import { RequestRuleData } from "./request-rules.ts";
import type { Rung } from "./rungs.ts";

/** A request's input, resolution rule, routing, and eventual outcome, as version 1 stored it. */
export const RequestsV1 = thingsPlugin.table("requests", {
	version: 1,
	columns: {
		request: RequestId,
		workspace: WorkspaceId,
		session: WorkspaceId,
		attentionAt: WorkspaceId,
		type: str(),
		version: int(),
		input: json(RequestValue, { version: 1 }),
		why: str(),
		by: json(Source, { version: 1 }),
		byKey: SourceKey,
		key: str(),
		origin: opt(json(RequestOrigin, { version: 1 })),
		rule: json(RequestRuleData, { version: 1 }),
		atLeast: str<Rung>(),
		tally: str<RequestTallyVisibility>(),
		raisedAt: EpochMs,
		expiresAt: EpochMs,
		closedAt: EpochMs,
		outcome: json(union([RequestOutcome, nul()]), { version: 1 }),
		entry: opt(str()),
		ancestors: opt(json(arr(str()), { version: 1 })),
		revision: str(),
		delivery: opt(str<RequestDeliveryStatus>()),
		removed: opt(int()),
	},
	key: ["request"],
	indexes: {
		by_place: ["workspace", "closedAt", "request"],
		by_session: ["session", "closedAt", "request"],
		by_session_revision: ["session", "revision"],
		by_asker: ["byKey", "closedAt", "request"],
		by_open_key: ["byKey", "workspace", "type", "key", "closedAt"],
		by_deadline: ["closedAt", "expiresAt", "request"],
		by_closed: ["closedAt", "request"],
		by_attention: ["attentionAt"],
		by_request_key: ["byKey", "type", "key", "request"],
	},
});

/**
 * Version 2: `notice`, whether settling tells the asking conversation (its type's at the raise: a type gone or changed
 * by the settlement decides nothing; every older request did); no index of closed requests, which only their purge
 * read (a closed request stays until its place's removal).
 */
export const Requests = evolveTable(RequestsV1, (t) => t.add("notice", bool({ default: true })).dropIndex("by_closed"));

const Reply = union([
	obj({ kind: lit("answer"), version: int(), value: RequestValue }),
	obj({ kind: lit("decline"), why: opt(str()) }),
]);

/** A person's membership and latest response on a request. */
export const RequestAddressees = thingsPlugin.table("request-addressees", {
	version: 1,
	columns: {
		request: RequestId,
		person: PersonId,
		eligible: bool(),
		closed: bool(),
		reply: json(union([Reply, nul()]), { version: 1 }),
		revision: str(),
		respondedAt: opt(EpochMs),
	},
	key: ["request", "person"],
	indexes: { by_inbox: ["person", "closed", "request"], by_revision: ["person", "revision"] },
});

/** The last accepted version and schema fingerprint of each request type. */
export const RequestForms = thingsPlugin.table("request-forms", {
	version: 1,
	columns: { type: str(), version: int(), fingerprint: str() },
	key: ["type"],
});

/**
 * One durable invocation's receipt for an elevation ask (`role` "admin"), or an older Role ask, it created or joined.
 * Retained with the request.
 */
export const RoleRequestInvocations = thingsPlugin.table("role-request-invocations", {
	version: 1,
	columns: { session: SessionId, workspace: WorkspaceId, role: str<Rung>(), invocation: str(), request: RequestId },
	key: ["session", "workspace", "role", "invocation"],
	indexes: { by_request: ["request"] },
});

/**
 * A session's agents' last approved elevation ask (target §13): what any later ask of theirs renews, however long ago,
 * so kept past the request itself; its place and how long it was given for (0: until taken back). Gone with the
 * session's removal.
 */
export const ElevationApprovals = thingsPlugin.table("elevation-approvals", {
	version: 1,
	columns: { session: SessionId, request: RequestId, workspace: WorkspaceId, lasted: int() },
	key: ["session"],
});

/** A worker request's conversation membership, with its confirmed card and settlement disposition. */
export const RequestConversations = thingsPlugin.table("request-conversations", {
	version: 1,
	columns: {
		request: RequestId,
		conversation: str(),
		toolCall: str(),
		card: str<RequestDeliveryStatus>(),
		entry: opt(str()),
		ancestors: opt(json(arr(str()), { version: 1 })),
		delivery: opt(str<RequestDeliveryStatus>()),
	},
	key: ["request", "conversation"],
});

/** A parked task's membership of a request, with its retry key. */
export const RequestWaiters = thingsPlugin.table("request-waiters", {
	version: 1,
	columns: {
		request: RequestId,
		session: WorkspaceId,
		conversation: str(),
		task: str(),
		key: str(),
		toolCall: opt(str()),
		entry: opt(str()),
		delivery: opt(str<RequestDeliveryStatus>()),
	},
	key: ["session", "task", "key"],
	indexes: { by_request: ["request", "task"] },
});
