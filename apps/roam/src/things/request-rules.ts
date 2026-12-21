// Resolution rules for requests, evaluated over a fixed set of addressees.

import { int, lit, obj, type Schema, type Static, str, union } from "@earendil-works/chord";
import type { JsonValue } from "@earendil-works/chord/json";
import type { PersonId } from "../api/v1/shared/ids.ts";

/** One response per addressee, replaced by their next response while the request is open. */
export type RequestResponse<A = JsonValue> =
	| { readonly kind: "answer"; readonly person: PersonId; readonly answer: A }
	| { readonly kind: "decline"; readonly person: PersonId; readonly why?: string };

/** The fixed electorate and the responses available to a resolver. */
export type RequestTally<A = JsonValue> = {
	readonly addressees: readonly PersonId[];
	/** Addressees removed after the raise. They still count toward the original majority. */
	readonly removed?: number;
	readonly responses: readonly RequestResponse<A>[];
	readonly expired: boolean;
};

/** The resolution rule's serializable part, which the page can use to display progress. */
export const RequestRuleData = union([
	obj({ kind: lit("first") }),
	obj({ kind: lit("quorum"), needs: int({ min: 1 }) }),
	obj({ kind: lit("majority"), field: str({ min: 1 }) }),
	obj({ kind: lit("everyone") }),
	obj({ kind: lit("custom") }),
]);
export type RequestRuleData = Static<typeof RequestRuleData>;

/** The custom rule's decision, with undefined meaning the request is still open. */
export type CustomRule<A, R> = {
	readonly kind: "custom";
	readonly schema: Schema<R>;
	readonly decide: (tally: RequestTally<A>) => R | undefined;
};

/** The five rules a request type may declare. */
export type RequestRule<A = JsonValue, R = JsonValue> =
	| Exclude<RequestRuleData, { readonly kind: "custom" }>
	| CustomRule<A, R>;

/** The first response closes the request. */
export function first(): { readonly kind: "first" } {
	return { kind: "first" };
}

/** Resolve once the requested number of people have answered. */
export function quorum(needs: number): { readonly kind: "quorum"; readonly needs: number } {
	if (!Number.isSafeInteger(needs) || needs < 1) throw new Error("A request quorum needs a positive integer.");
	return { kind: "quorum", needs };
}

/** Resolve when a value has more than half of all addressees' votes, or no value can reach that threshold. */
export function majority<const F extends string>(field: F): { readonly kind: "majority"; readonly field: F } {
	if (field.length === 0) throw new Error("A majority rule needs an answer field.");
	return { kind: "majority", field };
}

/** Resolve once every addressee has answered or declined. */
export function everyone(): { readonly kind: "everyone" } {
	return { kind: "everyone" };
}

/** A resolver with its own result schema, called again at expiry with the responses so far. */
export function custom<A, S extends Schema>(
	decide: (tally: RequestTally<A>) => Static<S> | undefined,
	schema: S,
): CustomRule<A, Static<S>> {
	return { kind: "custom", decide, schema: schema as Schema<Static<S>> };
}

/** The rule's result, before the store stamps the request and its time. */
export type RequestDecision =
	| { readonly kind: "resolved"; readonly result: JsonValue }
	| { readonly kind: "declined"; readonly by: PersonId; readonly why?: string };

/** Applies a rule to the responses available now. */
export function resolveRequest(
	rule: Exclude<RequestRule, CustomRule<JsonValue, JsonValue>>,
	{ addressees, responses, removed = 0 }: RequestTally,
): RequestDecision | undefined {
	if (rule.kind === "first") {
		const response = responses[0];
		if (response === undefined) return undefined;
		return response.kind === "answer"
			? { kind: "resolved", result: response.answer }
			: { kind: "declined", by: response.person, ...(response.why === undefined ? {} : { why: response.why }) };
	}
	const answered = responses.filter((response) => response.kind === "answer");
	switch (rule.kind) {
		case "quorum":
			return answered.length >= rule.needs ? { kind: "resolved", result: { answered: answered.length } } : undefined;
		case "everyone":
			return responses.length === addressees.length
				? { kind: "resolved", result: { answered: answered.length } }
				: undefined;
		case "majority": {
			const needed = Math.floor((addressees.length + removed) / 2) + 1;
			const outstanding = addressees.length - responses.length;
			const counts = new Map<string | number | boolean | null, number>();
			let highest = 0;
			for (const { answer } of answered) {
				if (answer === null || typeof answer !== "object" || Array.isArray(answer)) continue;
				const value = (answer as Readonly<Record<string, JsonValue>>)[rule.field];
				if (value === undefined || (value !== null && typeof value === "object")) continue;
				const count = (counts.get(value) ?? 0) + 1;
				if (count >= needed) return { kind: "resolved", result: { value, count } };
				counts.set(value, count);
				highest = Math.max(highest, count);
			}
			return highest + outstanding < needed ? { kind: "resolved", result: { value: null } } : undefined;
		}
	}
}
