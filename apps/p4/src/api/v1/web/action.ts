// A component's calls (`useAction`, target §5, §18).
// `run` takes one call at a time (a second answers `busy`), so a control pressed twice writes once. While a call is
// out the page keeps its object held, so no linger or cap cancels it. A change of object starts a new visit, clean: an
// earlier visit's call still answers its caller but changes nothing shown now. Visits are React state stored by an
// effect after commit, so a render React abandons stores nothing.
//
// An optimistic guess composes: `startTransition(async () => { guess(); await action.run(call); })` drops the guess
// after the answering host's commits (Chord settles a call after its changes reached the page).

import { useHost } from "@earendil-works/chord/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useErrorText } from "../../../things/texts.ts";
import { BACKGROUND_CONTEXT, type Context } from "../index.ts";
import { type Owned, RESOURCE, Resource } from "./access.ts";
import { heldStoreOf } from "./held-store.ts";

/** What a call answered: its value, its refusal in the reader's words, or `busy`: not run, a call was still out. */
export type Result<T> =
	| { readonly kind: "done"; readonly value: T }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "busy" };

/** What a call that ran answered: its value or its refusal (`overlap`'s calls always run). */
type Settled<T> = Exclude<Result<T>, { readonly kind: "busy" }>;

/** A component's calls: whether one is still out, the last refusal's words, and the ways to run one. */
export type Action = {
	/** Whether a call this visit started (`run`, `overlap`) is still out: until the last of them ends. */
	readonly pending: boolean;
	/** The last refusal of this visit's calls, in the reader's words; cleared by the next call. */
	readonly error: string | undefined;
	/**
	 * Runs `call` (from an event handler or an effect, never during a render) and answers its result; never throws or
	 * rejects. While a call of this visit is out (either member's) it runs nothing and answers `busy`: a deliberate
	 * single write (Save, Delete, Archive, Make), pressed twice, writes once.
	 */
	run<T>(call: (context: Context) => T | Promise<T>): Promise<Result<T>>;
	/**
	 * Runs `call` as `run` does, never refused: for calls meant to overlap, where each one counts or the latest wins (a
	 * send while the one before is out, two picks in flight, a search as the person types, a mark that only rises).
	 */
	overlap<T>(call: (context: Context) => T | Promise<T>): Promise<Settled<T>>;
};

/**
 * One visit's calls: whose (`owner`), which visit (`seq`, rising per component), how many are out, the last refusal.
 */
type Calls = {
	readonly owner: object;
	readonly seq: number;
	readonly running: number;
	readonly error: string | undefined;
};

/**
 * The calls of the component on the object `of` names (none: the component's own); see the file's head. The answer is
 * the same object while its state and the visit stay; `run` and `overlap` are one function each per visit and
 * language.
 */
export function useAction(of?: Owned): Action {
	const errorText = useErrorText();
	const store = heldStoreOf(useHost());
	// The component's own object when it names none: one for its life.
	const [own] = useState<object>(() => ({}));
	const resource = of?.[RESOURCE];
	const owner = resource ?? own;
	const [committed, setCalls] = useState<Calls>(() => ({ owner, seq: 0, running: 0, error: undefined }));
	// This render's visit: the committed one while its object is the one now, else the next, clean, stored after the
	// commit below (an abandoned render stores nothing).
	const calls =
		committed.owner === owner ? committed : { owner, seq: committed.seq + 1, running: 0, error: undefined };
	const { seq } = calls;
	useEffect(() => {
		if (committed.seq < seq)
			setCalls((before) => (before.seq < seq ? { owner, seq, running: 0, error: undefined } : before));
	}, [committed.seq, seq, owner]);
	// The calls out per visit, by owner and `seq` (the visit's key, as `same` reads it): made and written only by the
	// calls, never read in a render. Busy is decided at the call: two presses in one turn see the same render.
	const out = useRef<WeakMap<object, Map<number, number>>>(undefined);
	const members = useMemo(() => {
		const settle = async <T>(call: (context: Context) => T | Promise<T>): Promise<Settled<T>> => {
			out.current ??= new WeakMap();
			const visits = out.current.get(owner) ?? new Map<number, number>();
			out.current.set(owner, visits);
			visits.set(seq, (visits.get(seq) ?? 0) + 1);
			// A call of a visit not stored yet (pressed between its commit and its effect) stores it; one of an earlier
			// visit changes nothing.
			setCalls((before) =>
				same(before, owner, seq)
					? { ...before, running: before.running + 1, error: undefined }
					: before.seq < seq
						? { owner, seq, running: 1, error: undefined }
						: before,
			);
			const give = resource === undefined ? NOTHING_KEPT : store.keep(Resource.refOf(resource));
			let error: string | undefined;
			try {
				const value = await call(BACKGROUND_CONTEXT);
				return { kind: "done", value };
			} catch (failure) {
				error = errorText(failure);
				return { kind: "failed", error };
			} finally {
				// Once, however the call ended: the count (this call's own increment is still in it), the keep and the
				// shown state.
				const left = visits.get(seq)! - 1;
				if (left === 0) visits.delete(seq);
				else visits.set(seq, left);
				give();
				setCalls((before) =>
					same(before, owner, seq)
						? { ...before, running: before.running - 1, error: error ?? before.error }
						: before,
				);
			}
		};
		return {
			run: <T>(call: (context: Context) => T | Promise<T>): Promise<Result<T>> =>
				out.current?.get(owner)?.has(seq) === true ? Promise.resolve(BUSY) : settle(call),
			overlap: settle,
		};
	}, [owner, seq, resource, store, errorText]);
	const pending = calls.running > 0;
	const error = calls.error;
	return useMemo(() => ({ pending, error, ...members }), [pending, error, members]);
}

/** Whether `calls` are visit `seq` of `owner`. */
function same(calls: Calls, owner: object, seq: number): boolean {
	return calls.seq === seq && calls.owner === owner;
}

const BUSY = { kind: "busy" } as const;

const NOTHING_KEPT = (): void => {};
