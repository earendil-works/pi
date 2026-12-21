// A plugin's request declaration: its schemas, policy, and wording.

import { invalid, type MessageData, obj, type Schema, type Static, schemaFingerprint } from "@earendil-works/chord";
import { isJsonValue, type JsonValue } from "@earendil-works/chord/json";
import { checkValue } from "../api/v1/shared/check-value.ts";
import { messages } from "./messages.ts";
import type { RequestOutcome, RequestTallyVisibility } from "./request-contract.ts";
import {
	first,
	majority,
	type RequestDecision,
	type RequestRule,
	type RequestRuleData,
	type RequestTally,
	resolveRequest,
} from "./request-rules.ts";
import { RUNGS, type Rung } from "./rungs.ts";

/** The type's schemas, policy, and wording. */
export type RequestDeclaration<I extends Schema, A extends Schema, R> = {
	readonly version: number;
	readonly input: I;
	readonly answer?: A;
	readonly title?: string | MessageData;
	readonly raisedBy?: "people" | "agents";
	/** Opts in to authenticated worker raises with conversation delivery; `raisedBy` still applies. */
	readonly workerRaise?: true;
	/**
	 * `false`: settling places no status entry in the asking conversation, so it starts no turn; a worker raise's
	 * settlement wakes the task that raised it instead (`RequestSettled`): a gate parking the asking tool call.
	 */
	readonly notice?: false;
	readonly answeredBy: { readonly atLeast: Rung };
	readonly resolve?: RequestRule<Static<A>, R> | ((input: Static<I>) => RequestRule<Static<A>, R>);
	readonly lasts?: number;
	readonly tally?: RequestTallyVisibility;
	readonly describe?: (input: Static<I>) => string;
	readonly validateAnswer?: (input: Static<I>, answer: Static<A>) => void;
	readonly waiting?: string;
	readonly toAgent?: (outcome: TypedOutcome<Static<A>, R>) => string | undefined;
	readonly migrate?: {
		readonly input: (old: JsonValue, from: number) => Static<I>;
		readonly answer: (old: JsonValue, from: number) => Static<A>;
		/** A renamed majority field follows the answer migration. Other frozen rules retain their original meaning. */
		readonly majorityField?: (field: string, from: number) => string;
	};
};

type TypedOutcome<A, R> =
	| (Omit<Extract<RequestOutcome, { kind: "resolved" }>, "result" | "answers"> & {
			readonly result: R;
			readonly answers: readonly (Omit<
				Extract<RequestOutcome, { kind: "resolved" }>["answers"][number],
				"answer"
			> & { readonly answer: A | null })[];
	  })
	| Exclude<RequestOutcome, { kind: "resolved" }>;

/** Validated operations for the store and the original schemas for tools and forms. */
export type RequestType<I = unknown, A = unknown> = {
	readonly name: string;
	readonly version: number;
	readonly input: Schema<I>;
	readonly answer: Schema<A>;
	readonly fingerprint: string;
	readonly atLeast: Rung;
	readonly title?: string | MessageData;
	readonly raisedBy?: "people" | "agents";
	readonly workerRaise?: true;
	readonly notice?: false;
	readonly lasts: number;
	readonly tally: RequestTallyVisibility;
	readonly waiting?: string;
	inputAt(value: unknown, from?: number): JsonValue;
	answerAt(value: unknown, from?: number): JsonValue;
	validateAnswer(input: JsonValue, answer: JsonValue): void;
	toAgent(outcome: RequestOutcome): string | undefined;
	describeInput(value: JsonValue): string;
	ruleFor(value: JsonValue): RequestRuleData;
	ruleAt(value: JsonValue, rule: RequestRuleData, from: number): RequestRuleData;
	decide(value: JsonValue, rule: RequestRuleData, tally: RequestTally): RequestDecision | undefined;
};

/** Declares a named request type. Only the server registration makes it available for raises. */
export function defineRequest<const I extends Schema, const A extends Schema, R>(
	name: string,
	declaration: RequestDeclaration<I, A, R>,
): RequestType<Static<I>, Static<A>> {
	const {
		version,
		input,
		answer = obj({}),
		answeredBy,
		resolve,
		describe,
		waiting,
		migrate,
		title,
		raisedBy,
		workerRaise,
		notice,
		validateAnswer,
	} = declaration;
	const day = 86_400_000;
	const lasts = declaration.lasts ?? 7 * day;
	if (!Number.isSafeInteger(version) || version < 1) throw new Error(`${name}: expected a positive request version`);
	if (version > 1 && migrate === undefined) throw new Error(`${name}: version ${version} needs request migrations`);
	if (!RUNGS.includes(answeredBy.atLeast)) throw new Error(`${name}: expected an answering rung`);
	if (!Number.isSafeInteger(lasts) || lasts < 1 || lasts > 90 * day)
		throw new Error(`${name}: expected a request lifetime of at most 90 days`);

	// Input was checked by inputAt; its schema is the declaration's I.
	const ruleOf = (value: JsonValue) =>
		typeof resolve === "function" ? resolve(value as Static<I>) : (resolve ?? first());
	const customRuleOf = (value: JsonValue) => {
		const current = ruleOf(value);
		if (current.kind !== "custom")
			throw invalid("args", `${name}: its custom resolver is unavailable`, {
				message: messages.message("requestNotReadable"),
			});
		return current;
	};
	const read = (
		field: "input" | "answer" | "result",
		schema: Schema,
		value: unknown,
		from: number,
		migration?: (old: JsonValue, version: number) => unknown,
	): JsonValue => {
		const invalidValue =
			from !== version || field === "result"
				? "requestNotReadable"
				: field === "answer"
					? "requestAnswerInvalid"
					: "requestInputInvalid";
		if (!isJsonValue(value))
			throw invalid("args", `${name}: ${field} must be JSON`, {
				message: messages.message(invalidValue),
			});
		if (from > version || (from < version && migration === undefined))
			throw invalid("args", `${name}: cannot read ${field} version ${from} at ${version}`, {
				message: messages.message("requestNotReadable"),
			});
		const current = from === version ? value : migration!(value, from);
		const problem = checkValue(schema, current);
		if (problem !== undefined || !isJsonValue(current))
			throw invalid("args", `${name}: invalid ${field}${problem === undefined ? "" : ` at ${problem}`}`, {
				message: messages.message(invalidValue),
			});
		return current;
	};
	return {
		name,
		version,
		input: input as Schema<Static<I>>,
		answer: answer as Schema<Static<A>>,
		fingerprint: `${schemaFingerprint(input, `${name} input`)}:${schemaFingerprint(answer, `${name} answer`)}`,
		atLeast: answeredBy.atLeast,
		lasts,
		...(title === undefined ? {} : { title }),
		...(raisedBy === undefined ? {} : { raisedBy }),
		...(workerRaise === undefined ? {} : { workerRaise }),
		...(notice === undefined ? {} : { notice }),
		tally: declaration.tally ?? "always",
		...(waiting === undefined ? {} : { waiting }),
		inputAt: (value, from = version) => read("input", input, value, from, migrate?.input),
		answerAt: (value, from = version) => read("answer", answer, value, from, migrate?.answer),
		describeInput: (value) => describe?.(value as Static<I>) ?? (typeof title === "string" ? title : name),
		validateAnswer: (input, answer) => validateAnswer?.(input as Static<I>, answer as Static<A>),
		toAgent: (outcome) => declaration.toAgent?.(outcome as TypedOutcome<Static<A>, R>),
		ruleFor: (value) => {
			const rule = ruleOf(value);
			return rule.kind === "custom" ? { kind: "custom" } : rule;
		},
		ruleAt: (value, rule, from) => {
			if (rule.kind === "custom") customRuleOf(value);
			if (rule.kind !== "majority" || from === version) return rule;
			const field = migrate?.majorityField?.(rule.field, from) ?? rule.field;
			const current = ruleOf(value);
			if (current.kind !== "majority" || current.field !== field)
				throw invalid("args", `${name}: its original majority field needs a migration`, {
					message: messages.message("requestNotReadable"),
				});
			return majority(field);
		},
		decide: (value, rule, tally) => {
			if (rule.kind !== "custom") return resolveRequest(rule, tally);
			const current = customRuleOf(value);
			// Every answer in the tally was read through this declaration's schema.
			const result = current.decide(tally as RequestTally<Static<A>>);
			if (result === undefined) return undefined;
			return { kind: "resolved", result: read("result", current.schema, result, version) };
		},
	};
}
