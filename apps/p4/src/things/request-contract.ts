// The shared contracts for requests and the per-person Inbox.

import {
	arr,
	type Brand,
	bool,
	evolve,
	int,
	lit,
	MessageSchema,
	map,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type Schema,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/chord";
import type { JsonValue } from "@earendil-works/chord/json";
import { Server } from "../api/v1/index.ts";
import { described } from "../api/v1/shared/described.ts";
import { EpochMs, KindName, PersonId, SessionId, SourceKey, WorkspaceId } from "../api/v1/shared/ids.ts";
import { Source } from "./contract.ts";
import { thingsPlugin } from "./plugin.ts";
import { RequestRuleData } from "./request-rules.ts";
import { Rung } from "./rungs.ts";

/** An opaque identifier assigned by the request store. */
export type RequestId = Brand<string, "request">;
export const RequestId = str<RequestId>();

// The request type supplies the schema for this value; the store must check strict JSON before persisting it.
export const RequestValue = unknown() as Schema<JsonValue>;

/** The bounded reason a person or a server can write. */
export const RequestWhy = str({ max: 4000 });

/** The built-in Question's fields, also used by the ask tool. */
export const QuestionFields = {
	question: described(str({ min: 1, max: 4000 }), "The question the person sees."),
	choices: opt(
		described(arr(str({ min: 1, max: 400 }), { min: 2, max: 10 }), "The offered answers. Omit for a written reply."),
	),
};
export const QuestionInput = obj(QuestionFields);
export const QuestionAnswer = obj({ text: str({ min: 1, max: 4000 }) });

/** The input a workspace holder may provide to raise a request. */
export const RequestFields = {
	type: str({ min: 1, max: 256 }),
	input: RequestValue,
	why: RequestWhy,
	to: opt(arr(PersonId)),
	key: opt(str({ min: 1, max: 512 })),
	lasts: opt(int({ min: 1 })),
};

/** A trusted server raise names its workspace and source explicitly. */
export const ServerRequestFields = { ...RequestFields, workspace: WorkspaceId, by: Source };

const DurableIdText = str({ pattern: "^[1-9][0-9]{0,15}$" });

/** A worker request's route back to its conversation and the operation it proposes to run. */
export const RequestOrigin = obj({
	conversation: DurableIdText,
	toolCall: opt(str()),
	task: opt(DurableIdText),
	operation: opt(obj({ name: str(), arguments: RequestValue })),
});
export type RequestOrigin = Static<typeof RequestOrigin>;

/** A person's answer recorded in a settled request. */
export const RequestAnswer = obj({ person: PersonId, name: opt(str()), at: opt(EpochMs), answer: RequestValue });
export type RequestAnswer = Static<typeof RequestAnswer>;

const OutcomeFields = { request: RequestId, at: EpochMs };

/** How a request settled; an open request has no outcome. */
export const RequestOutcome = union([
	obj({ ...OutcomeFields, kind: lit("resolved"), result: RequestValue, answers: arr(RequestAnswer) }),
	obj({ ...OutcomeFields, kind: lit("declined"), by: PersonId, name: opt(str()), why: opt(RequestWhy) }),
	obj({ ...OutcomeFields, kind: lit("expired"), answers: arr(RequestAnswer) }),
	obj({ ...OutcomeFields, kind: lit("closed"), why: oneOf("withdrawn", "asker-gone", "place-gone") }),
]);
export type RequestOutcome = Static<typeof RequestOutcome>;

/** The new request, or the current outcome of a keyed retry. */
export const RaisedRequest = obj({ request: RequestId, status: union([lit("open"), RequestOutcome]) });
export type RaisedRequest = Static<typeof RaisedRequest>;

/** Whether the request's tally is public to its readers before they answer. */
export const RequestTallyVisibility = oneOf("always", "after-answer", "when-closed");
export type RequestTallyVisibility = Static<typeof RequestTallyVisibility>;

/** Whether the request's notice has reached its conversation. */
export const RequestDeliveryStatus = oneOf("pending", "delivered", "gone");
export type RequestDeliveryStatus = Static<typeof RequestDeliveryStatus>;

const OutcomeView = union([
	obj({ ...OutcomeFields, kind: lit("resolved"), result: opt(RequestValue), answers: opt(arr(RequestAnswer)) }),
	obj({ ...OutcomeFields, kind: lit("declined"), by: opt(PersonId), name: opt(str()), why: opt(RequestWhy) }),
	obj({ ...OutcomeFields, kind: lit("expired"), answers: opt(arr(RequestAnswer)) }),
	obj({ ...OutcomeFields, kind: lit("closed"), why: oneOf("withdrawn", "asker-gone", "place-gone") }),
]);

/** An outcome without the result, answers or identity of the person who declined. */
export function publicRequestOutcome(outcome: RequestOutcome): Static<typeof OutcomeView> {
	const { request, at, kind } = outcome;
	return kind === "closed" ? { request, at, kind, why: outcome.why } : { request, at, kind };
}

const RequestViewFields = {
	request: RequestId,
	type: str({ min: 1, max: 256 }),
	workspace: WorkspaceId,
	place: str(),
	asker: str(),
	why: RequestWhy,
	input: RequestValue,
	description: str(),
	title: opt(union([str(), MessageSchema])),
	waiting: opt(str()),
	rule: RequestRuleData,
	atLeast: Rung,
	raisedAt: EpochMs,
	expiresAt: EpochMs,
	eligible: int(),
	answered: int(),
	declined: opt(int()),
	canAnswer: bool(),
	canWithdraw: bool(),
	outcome: union([OutcomeView, nul()]),
	delivery: opt(RequestDeliveryStatus),
	available: bool(),
	conversation: opt(
		obj({
			session: SessionId,
			key: str(),
			entry: opt(str()),
			toolCall: opt(str()),
			ancestors: opt(arr(str())),
		}),
	),
	youDeclined: opt(bool()),
	youAnswered: bool(),
	yourAnswer: opt(RequestValue),
	answers: opt(arr(RequestAnswer)),
};

/** The viewer's request row after tally and transcript access checks. */
export const RequestView = obj(RequestViewFields);
export type RequestView = Static<typeof RequestView>;

/** An exact committed transcript location supplied by an inline card. */
export const RequestReadAt = obj({ session: SessionId, conversation: str(), entry: str() });
export type RequestReadAt = Static<typeof RequestReadAt>;

export const RequestV1 = thingsPlugin.remote("request", {
	version: 1,
	params: { request: RequestId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		read: method(obj({}), RequestView),
		answer: method(obj({ answer: RequestValue }), union([RequestOutcome, nul()])),
		decline: method(obj({ why: opt(RequestWhy) }), union([RequestOutcome, nul()])),
		withdraw: method(obj({}), RequestOutcome),
	},
	ticks: { view: { gives: ["read"] }, respond: { gives: ["answer", "decline"] }, ask: { gives: ["withdraw"] } },
});

/** A person's request. The store rechecks response and withdrawal authority in the committing transaction. */
export const Request = evolve(RequestV1, (e) => e.args("read", obj({ at: opt(RequestReadAt) })));

/** The stored target of an internal Make request; registry changes cannot switch its category. */
export const ThingRequestTargetFields = { kind: KindName, category: oneOf("kind", "interface") };
const ThingRequestTarget = obj(ThingRequestTargetFields);
export type ThingRequestTarget = Static<typeof ThingRequestTarget>;

/** The immutable fields needed to decide the members of a Request hold. */
export const RequestHead = obj({
	workspace: WorkspaceId,
	byKey: SourceKey,
	atLeast: Rung,
	make: opt(ThingRequestTarget),
});
export type RequestHead = Static<typeof RequestHead>;

/** The store's view before checking transcript access. */
export const StoredRequestView = obj({ ...RequestViewFields, askingSession: opt(SessionId) });
export type StoredRequestView = Static<typeof StoredRequestView>;

/** The store's page, before the serving object checks conversation links. */
export const StoredRequestPage = obj({ rows: arr(StoredRequestView), next: opt(RequestId) });

export const RequestPageFields = { after: opt(RequestId), limit: int({ min: 1, max: 100 }) };
export const RequestInboxFields = { closed: bool(), ...RequestPageFields };
export const RequestInboxPage = obj({ rows: arr(RequestView), next: opt(RequestId) });

/** The signed-in person's Inbox, with separately paged open and closed sections. */
export const RequestInboxV1 = thingsPlugin.remote("request-inbox", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { revision: str() },
	methods: {
		count: method(obj({}), int()),
		page: method(obj(RequestInboxFields), RequestInboxPage),
	},
});

/** Adds a page with the same actionable membership as count. */
export const RequestInbox = evolve(RequestInboxV1, (e) =>
	e.addMethod("actionablePage", obj(RequestPageFields), RequestInboxPage),
);

/** A worker's request status, with only the fields safe to quote in its transcript. */
const SessionRequestStatus = oneOf("open", "resolved", "declined", "expired", "closed");
const SessionRequestReceiptFields = { request: RequestId, status: SessionRequestStatus };
export const SessionRequestReceipt = obj(SessionRequestReceiptFields);
export type SessionRequestReceipt = Static<typeof SessionRequestReceipt>;
export const SessionRequestRow = obj({
	...SessionRequestReceiptFields,
	type: str(),
	raisedAt: EpochMs,
	expiresAt: EpochMs,
	closedAt: opt(EpochMs),
});
export type SessionRequestRow = Static<typeof SessionRequestRow>;

const SessionRequestCursor = str({ max: 1024 });
export const SessionRequestPageArgs = obj({
	closed: bool(),
	after: opt(SessionRequestCursor),
	limit: RequestPageFields.limit,
});
export const SessionRequestPage = obj({ rows: arr(SessionRequestRow), next: opt(SessionRequestCursor) });

/** Status of the requests raised by a session, held by that session's worker. */
export const SessionRequestsV1 = thingsPlugin.remote("session-requests", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		page: method(SessionRequestPageArgs, SessionRequestPage),
		read: method(obj({ request: RequestId }), SessionRequestRow),
	},
});

/** The worker can also discover the JSON Schema of the suggestions a Make request accepts. */
export const SessionRequests = evolve(SessionRequestsV1, (e) =>
	e.addMethod("requestSchema", obj({ kind: KindName }), map(RequestValue)),
);

const OriginToolCall = str({ min: 1, max: 400 });
const OrdinaryOriginFields = { conversation: DurableIdText, toolCall: OriginToolCall };

// Older workers can ask a Question at their own session and withdraw it.
const SessionRequestWritesV1 = thingsPlugin.remote("session-request-writes", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		raise: method(
			obj({
				input: QuestionInput,
				why: RequestWhy,
				to: opt(arr(PersonId)),
				origin: obj(OrdinaryOriginFields),
				invocation: DurableIdText,
			}),
			SessionRequestReceipt,
		),
		withdraw: method(obj({ request: RequestId }), SessionRequestReceipt),
	},
});

/** A typed raise from the trusted worker runtime, with the invocation identity supplied by its harness. */
export const SessionRequestRaise = obj({
	type: RequestFields.type,
	input: RequestValue,
	why: RequestWhy,
	workspace: opt(WorkspaceId),
	to: RequestFields.to,
	origin: obj(OrdinaryOriginFields),
	invocation: DurableIdText,
});

/** The session's worker can raise registered worker-enabled types and withdraw its own requests. */
export const SessionRequestWrites = evolve(SessionRequestWritesV1, (e) => e.args("raise", SessionRequestRaise));

const SessionDeliveryFields = { request: RequestId, ...OrdinaryOriginFields };
/** How a request settled, as its deliveries say it. */
export const SettlementStatus = oneOf("resolved", "declined", "expired", "closed");

/** The original Question delivery wire, also accepted from persisted v1 jobs. */
export const QuestionDelivery = union([
	obj({ ...SessionDeliveryFields, kind: lit("raised") }),
	obj({
		...SessionDeliveryFields,
		kind: lit("settled"),
		status: SettlementStatus,
		answer: opt(QuestionAnswer),
	}),
]);

/** How an elevation ended, as its agents are told: its `until` came, someone took it back, or its place was removed. */
export const ElevationEnding = union([
	obj({ kind: lit("expired") }),
	// `by`: the person; none for server code.
	obj({ kind: lit("taken-back"), by: opt(PersonId) }),
	obj({ kind: lit("removed") }),
]);
export type ElevationEnding = Static<typeof ElevationEnding>;

/** `ElevationEnding`'s kinds, each once (each checked to be one of its cases). */
const ENDS = ["expired", "taken-back", "removed"] as const satisfies readonly ElevationEnding["kind"][];

/** Why an elevation ended, as the worker's delivery names it: `ElevationEnding`'s kind. */
export const ElevationEnd = oneOf(...ENDS);

/** What the server delivers to one conversation: Question's checked answer, other worker requests' card and status. */
const ConversationDeliveries = [
	QuestionDelivery,
	obj({ ...SessionDeliveryFields, kind: lit("card") }),
	obj({ request: RequestId, conversation: DurableIdText, kind: lit("notice"), status: SettlementStatus }),
] as const;

/** The server's delivery to one conversation, version 2 (before an elevation's end): kept for older holders. */
export const SessionRequestDeliveryV2 = union(ConversationDeliveries);

/** An elevation's end (`elevation`, target §11 "Elevations"), as delivered to the conversation chosen for it. */
const ElevationDelivery = obj({
	kind: lit("elevation"),
	id: str({ min: 1, max: 400 }),
	conversation: DurableIdText,
	text: str({ max: 2000 }),
	// What the transcript shows people: where it held and who took it back, by name, and why it ended.
	place: str({ max: 400 }),
	why: ElevationEnd,
	by: opt(str({ max: 400 })),
});

/** The server's delivery to a session, version 3 (before a parked task's wake): kept for older holders. */
export const SessionRequestDeliveryV3 = union([...ConversationDeliveries, ElevationDelivery]);

/**
 * The server's delivery to a session: Question's checked answer, other worker requests' card and status to their
 * conversation; an elevation's end (`elevation`) to the conversation chosen for it (the session's main as it was first
 * tried), its text the agent reads and `id` what makes a placement once only; and a `notice: false` request's
 * settlement (`wake`) to the task that raised it (a gate's parked call), as `RequestSettled` keyed by the request: its
 * status, and a resolved one's result.
 */
export const SessionRequestDelivery = union([
	...ConversationDeliveries,
	ElevationDelivery,
	obj({
		request: RequestId,
		conversation: DurableIdText,
		kind: lit("wake"),
		task: DurableIdText,
		status: SettlementStatus,
		result: opt(RequestValue),
	}),
]);
export type SessionRequestDelivery = Static<typeof SessionRequestDelivery>;

/** What a pending job retains: the accepted Question answer lives only on the request. */
export const RequestDeliveryReference = union([
	obj({ ...SessionDeliveryFields, kind: lit("raised") }),
	obj({ ...SessionDeliveryFields, kind: lit("settled"), status: SettlementStatus }),
	obj({ ...SessionDeliveryFields, kind: lit("card") }),
	obj({ request: RequestId, conversation: DurableIdText, kind: lit("notice"), status: SettlementStatus }),
	// An elevation's end: its row in the ends to tell (`ElevationEnds`), deleted once placed.
	obj({ kind: lit("elevation"), id: str({ min: 1, max: 100 }) }),
]);
export type RequestDeliveryReference = Static<typeof RequestDeliveryReference>;

/** A delivery of a request's own (its entry, card or settlement): every kind but an elevation's end. */
export type RequestEntryReference = Exclude<RequestDeliveryReference, { kind: "elevation" }>;

/** What committed in the destination conversation, or that the destination is gone. */
export const SessionRequestDeliveryResult = union([
	obj({ kind: lit("delivered"), entry: str(), ancestors: opt(arr(str())) }),
	obj({ kind: lit("gone") }),
]);
export type SessionRequestDeliveryResult = Static<typeof SessionRequestDeliveryResult>;
