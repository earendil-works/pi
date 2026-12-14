// One answer object per source and change, for the base's page hooks (`useHeldOutcome`, the things layer's holds and
// lists): a hook answers what a hold or a list tells (a list's value, a reference's state) as an object of its own
// (`{ kind: "ready", rows }`); built afresh in each render, it would be a new object every time, and a reader's
// `useMemo`, effect or `memo` keyed on it would run on every render (and loop, where an effect sets a parent's state from
// it). `answerCache(build)` builds the answer once per source object (a list's value, a reference) and its inputs
// (compared by identity), at the source, so every component reading that source gets the same object until the source
// changes, with no memo of its own. Its entries live as long as their source (a `WeakMap`). What a component composes
// from its own state is its memo's (`useMemo`), not this. Base page code only: not exported from `/v1/web`.

/**
 * `build` with one answer per `source` and `inputs`: the same object while the source is the same and each input is
 * the same (`Object.is`), a new one built when one changed; kept as long as the source.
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
