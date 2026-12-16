// The shared contracts for raising and settling a request in a workspace.

import {
	arr,
	type Brand,
	int,
	lit,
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
import { EpochMs, PersonId } from "../api/v1/shared/ids.ts";

/** An opaque identifier assigned by the request store. */
export type RequestId = Brand<string, "request">;
export const RequestId = str<RequestId>();

// The request type supplies the schema for this value; the store must check strict JSON before persisting it.
export const RequestValue = unknown() as Schema<JsonValue>;

const Why = str({ max: 4000 });

/** The input a workspace holder may provide to raise a request. */
export const RequestFields = {
	type: str({ min: 1, max: 256 }),
	input: RequestValue,
	why: Why,
	to: opt(arr(PersonId)),
	key: opt(str({ min: 1, max: 512 })),
	lasts: opt(int({ min: 1 })),
};

/** A worker request's route back to its conversation and the operation it proposes to run. */
export const RequestOrigin = obj({
	conversation: str({ pattern: "^[1-9][0-9]{0,15}$" }),
	toolCall: opt(str()),
	task: opt(str({ pattern: "^[1-9][0-9]{0,15}$" })),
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
	obj({ ...OutcomeFields, kind: lit("declined"), by: PersonId, name: opt(str()), why: opt(Why) }),
	obj({ ...OutcomeFields, kind: lit("expired"), answers: arr(RequestAnswer) }),
	obj({ ...OutcomeFields, kind: lit("closed"), why: oneOf("withdrawn", "asker-gone", "place-gone") }),
]);
export type RequestOutcome = Static<typeof RequestOutcome>;

/** Whether the request's tally is public to its readers before they answer. */
export const RequestTallyVisibility = oneOf("always", "after-answer", "when-closed");
export type RequestTallyVisibility = Static<typeof RequestTallyVisibility>;

/** Whether the request's notice has reached its conversation. */
export const RequestDeliveryStatus = oneOf("pending", "delivered", "gone");
export type RequestDeliveryStatus = Static<typeof RequestDeliveryStatus>;
