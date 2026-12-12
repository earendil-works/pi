// The methods a page stand-in's page called on its server (`log.calls`), and their answers: a method writing the
// person's own data changes the model (`objects.ts`) and is only recorded; any other is answered by the test's
// `answers` (a value, or a refusal it throws), and refused when the test gives none, naming the call: a test states what
// each call it causes answers.

import type { Context, JsonValue } from "@earendil-works/p4/v1";

/** One method call the page made: the object's contract, its params, the method and its arguments. */
export type StandInCall = {
	readonly contract: string;
	readonly params: Readonly<Record<string, JsonValue>>;
	readonly method: string;
	readonly args: unknown;
};

/**
 * How a test answers the page's calls: the method's result for `call` (`null` for a method answering nothing), a
 * rejection it throws, or `undefined`: no answer, the call refused.
 */
export type StandInAnswers = (call: StandInCall, context: Context) => unknown;

/** The calls recorded so far, and the test's answers. */
export class StandInCalls {
	readonly log: StandInCall[] = [];
	readonly #answers: StandInAnswers;

	constructor(answers: StandInAnswers) {
		this.#answers = answers;
	}

	/** Records `call`, answered by the model (the person's own data). */
	record(call: StandInCall): void {
		this.log.push(call);
	}

	/** Records `call` and answers it as the test says; refused when the test gives no answer. */
	async answer(call: StandInCall, context: Context): Promise<never> {
		this.log.push(call);
		const answer = await this.#answers(call, context);
		if (answer === undefined) {
			throw new Error(`stand-ins: no answer for ${call.contract}.${call.method} (pageStandIns' answers gives none)`);
		}
		// The test answers in the method's result schema, which Chord checks on its way to the page.
		return answer as never;
	}
}
