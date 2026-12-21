// A component's calls (`useAction`, target §5, §18).
// `run` takes one call at a time (a second answers `busy`), so a control pressed twice writes once; a busy answer is
// reported once per visit (`reportWarning`, naming where `run` was called), so a call meant to overlap written with
// `run` shows at once. While a call is out the page keeps its object held, so no linger or cap cancels it. A change of
// object starts a new visit, clean: an earlier visit's call still answers its caller but changes nothing shown now.
//
// Each render derives its visit from the committed one, kept in a ref written at commit by a layout effect: a render
// React abandons stores nothing, and a change of object renders nothing more than that change. The write comes before
// any event or passive effect can call; a child's layout effect runs before it and calls as the new visit. State holds
// only what is shown: the calls of the newest visit that made any, by `seq` alone (no object, so a released one stays
// collectable). It never moves to an earlier visit, and a call known to be earlier schedules no render.
//
// An optimistic guess composes: `startTransition(async () => { guess(); await action.run(call); })` drops the guess
// after the answering host's commits (Chord settles a call after its changes reached the page).

import { useHost } from "@earendil-works/chord/react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useErrorText } from "../../../things/texts.ts";
import { BACKGROUND_CONTEXT, type Context, reportWarning } from "../index.ts";
import { type Owned, RESOURCE, Resource } from "./access.ts";
import { heldStoreOf } from "./held-store.ts";
import { siteOf } from "./read-tracker.ts";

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

/** A visit by its key: its object and `seq` (rising at each change of object, per component). */
type Visit = { readonly owner: object; readonly seq: number };

/** One visit's calls: which visit (`seq`), how many are out, the last refusal. */
type Calls = { readonly seq: number; readonly running: number; readonly error: string | undefined };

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
	// The committed visit, written at commit only: this render's is it while its object is the one now, else the next.
	const visited = useRef<Visit>(undefined);
	const last = visited.current;
	const seq = last === undefined ? 0 : last.owner === owner ? last.seq : last.seq + 1;
	useLayoutEffect(() => {
		visited.current = { owner, seq };
	}, [owner, seq]);
	// What is shown: the calls of the newest visit that made any; this visit's while it is that one, else none.
	const [shown, setShown] = useState<Calls>();
	const calls = shown?.seq === seq ? shown : undefined;
	// The calls out per visit, by `seq`: made and written only by the calls, never read in a render. Busy is decided at
	// the call: two presses in one turn see the same render.
	const out = useRef<Map<number, number>>(undefined);
	// Whether this visit's `run` reported a busy answer (`warnBusy`): one bit per visit, made with it and captured by
	// its callbacks (a saved one reports for its own visit); it holds no object, and survives the visit's re-renders
	// and language changes.
	// biome-ignore lint/correctness/useExhaustiveDependencies: one bit per visit, its key `seq`.
	const warned = useMemo<Warned>(() => ({ warned: false }), [seq]);
	const members = useMemo(() => {
		// Whether this visit is earlier than the committed one now (read at a call's start and again at its end).
		const earlier = (): boolean => visited.current !== undefined && seq < visited.current.seq;
		const settle = async <T>(call: (context: Context) => T | Promise<T>): Promise<Settled<T>> => {
			out.current ??= new Map();
			const visits = out.current;
			visits.set(seq, (visits.get(seq) ?? 0) + 1);
			// A call of an earlier visit (a saved callback) sets nothing shown, at its start or its end: no render. One of a
			// visit committed but not written yet (a child's layout effect runs before this hook's) is this visit's: only
			// an earlier `seq` is earlier. Two such calls in that window (a new one and a saved one) both reach the
			// updater, which keeps the newer visit's.
			if (!earlier())
				setShown((before) =>
					before === undefined || before.seq < seq
						? { seq, running: 1, error: undefined }
						: before.seq === seq
							? { seq, running: before.running + 1, error: undefined }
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
				if (!earlier())
					setShown((before) =>
						before?.seq === seq ? { seq, running: before.running - 1, error: error ?? before.error } : before,
					);
			}
		};
		return {
			run: <T>(call: (context: Context) => T | Promise<T>): Promise<Result<T>> => {
				if (out.current?.has(seq) !== true) return settle(call);
				warnBusy(warned);
				return Promise.resolve(BUSY);
			},
			overlap: settle,
		};
	}, [seq, resource, store, errorText, warned]);
	const pending = calls !== undefined && calls.running > 0;
	const error = calls?.error;
	return useMemo(() => ({ pending, error, ...members }), [pending, error, members]);
}

const BUSY = { kind: "busy" } as const;

/** Whether a visit's `run` reported a busy answer yet. */
type Warned = { warned: boolean };

/**
 * Reports a `run` that answered busy (`reportWarning`, as the read-but-never-used check does), once per visit
 * (`visit`, its bit): a deliberate single write pressed twice says it once; a call meant to overlap written with `run`
 * shows at its first refusal, naming where it was called.
 */
function warnBusy(visit: Warned): void {
	if (visit.warned) return;
	visit.warned = true;
	const site = siteOf(new Error("pi-roam: where run answered busy"), "a component");
	reportWarning(
		`pi-roam: ${site}: run answered busy: a call of this visit was still out. A call meant to overlap uses action.overlap.`,
		BACKGROUND_CONTEXT,
	);
}

const NOTHING_KEPT = (): void => {};
