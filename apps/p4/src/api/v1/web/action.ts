// A component's calls (target §5, §18): `useAction(held?)` answers whether a call it ran is still out and the last
// refusal in the reader's words, and `run(call)`, which answers the call's `Result` and never throws or rejects (a
// call that throws before its first `await` is a refusal too, and ends as one). Its state belongs to the resource the
// calls act on, the reference `held` was made of (none: the component's own): a component shown for another target is
// clean at once, and a call of the target before still answers its caller but never sets what shows for the new one.
// So an optimistic guess composes with it: `startTransition(async () => { guess(); await action.run(call); })` drops
// the guess when the call answered, after the answering host's commits (Chord: a call settles after the changes it
// committed reached the page). Browser only, exported from `/v1/web`.

import { useCallback, useMemo, useState } from "react";
import { useErrorText } from "../../../things/texts.ts";
import { BACKGROUND_CONTEXT, type Context } from "../index.ts";
import { type AnyHeld, resourceOf } from "./access.ts";

/** What a call answered: its value, or its refusal in the reader's words. */
export type Result<T> =
	| { readonly kind: "done"; readonly value: T }
	| { readonly kind: "failed"; readonly error: string };

/** A component's calls: whether one is still out, the last refusal's words, and the way to run one. */
export type Action = {
	/** Whether a call `run` started for this resource is still out: until the last of overlapping calls ends. */
	readonly pending: boolean;
	/** The last refusal of this resource's calls, in the reader's words; cleared by the next run. */
	readonly error: string | undefined;
	/** Runs `call` (from an event handler, never during a render) and answers its result; never throws or rejects. */
	run<T>(call: (context: Context) => T | Promise<T>): Promise<Result<T>>;
};

/** The calls' state of one resource. */
type Calls = { readonly owner: object; readonly running: number; readonly error: string | undefined };

/**
 * The calls of the component on the resource `held` was made of (none: the component's own); see the file's head. The
 * answer is the same object while its state and the resource stay; `run` is one function per resource and language.
 */
export function useAction(held?: AnyHeld): Action {
	const errorText = useErrorText();
	// The component's own resource when it names none: one object for its life.
	const [own] = useState<object>(newOwner);
	const owner = (held === undefined ? undefined : resourceOf(held)) ?? own;
	const [calls, setCalls] = useState<Calls>({ owner, running: 0, error: undefined });
	const shown = calls.owner === owner ? calls : undefined;
	const run = useCallback(
		async <T>(call: (context: Context) => T | Promise<T>): Promise<Result<T>> => {
			// The state is one resource's: a call of another resource starts it afresh, and an answer of a resource no
			// longer shown changes nothing.
			setCalls((before) => ({
				owner,
				running: before.owner === owner ? before.running + 1 : 1,
				error: undefined,
			}));
			const ended = (error: string | undefined) =>
				setCalls((before) =>
					before.owner === owner ? { owner, running: before.running - 1, error: error ?? before.error } : before,
				);
			try {
				const value = await call(BACKGROUND_CONTEXT);
				ended(undefined);
				return { kind: "done", value };
			} catch (failure) {
				const error = errorText(failure);
				ended(error);
				return { kind: "failed", error };
			}
		},
		[owner, errorText],
	);
	const pending = (shown?.running ?? 0) > 0;
	const error = shown?.error;
	return useMemo(() => ({ pending, error, run }), [pending, error, run]);
}

/** A component's own resource: an object of its own. */
function newOwner(): object {
	return {};
}
