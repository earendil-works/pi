// One answer object per source and change, for the base's page hooks (holds and lists).
// Built afresh in each render, an answer would be a new object every time, and a reader's `useMemo`, effect or `memo`
// keyed on it would run on every render (and loop, where an effect sets a parent's state from it). Kept at the source,
// every component reading it gets the same object with no memo of its own; entries live as long as their source.
// Base page code only: not exported from `/v1/web`.

/**
 * `build` with one answer per `source` and `inputs`: the same object while the source is the same and each input is
 * the same (`Object.is`), a new one built when one changed; kept as long as the source, its last inputs with it. So
 * an input that may be retired before the source (a registry value, a plugin's code) is no input here: it would live
 * as long as the source (the base passes a list reference's own `more` and the reader's error text).
 */
export function answerCache<S extends object, I extends readonly unknown[], T>(
	build: (source: S, ...inputs: I) => T,
): (source: S, ...inputs: I) => T {
	const kept = new WeakMap<S, { readonly inputs: I; readonly answer: T }>();
	return (source, ...inputs) => {
		const last = kept.get(source);
		if (last?.inputs.every((input, at) => Object.is(input, inputs[at]))) return last.answer;
		const answer = build(source, ...inputs);
		kept.set(source, { inputs, answer });
		return answer;
	};
}
