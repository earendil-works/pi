// `TuiScope` (slice 11 §4, decision "Slice 11, P9"; p2's `TuiScope`): a terminal component's Chord resources, the
// counterpart of the React bindings for terminal UI libraries. It holds references, follows watchables and registries,
// calls one `changed` callback (the app's redraw) on every change, reads a reference while it is live, subscribes to
// event members, and releases everything at `dispose`. Its page state
// is the host's, shared by every scope (React's `usePageState`): a scope opened again after a plugin reload finds it.
// Its messages render in the host's language, and a change of the locale or a translation redraws. A reader can show
// an optimistic value while a call is pending (React's `useOptimistic`).
// References wait and rebind by themselves (no retry loop, unlike p2's); no terminal library dependency.

import { BACKGROUND_CONTEXT, withAbortSignal } from "../context/index.ts";
import type { Contract, EventMember, ParamsOf } from "../contracts/index.ts";
import type { MessageData, Principal } from "../data/index.ts";
import type { Host, Reference } from "../host/index.ts";
import type { Registry } from "../registries/index.ts";
import { hostLanguage, type Language, type Messages, type Translator } from "../surfaces/index.ts";
import { type LiveRef, liveGrant } from "../surfaces/live.ts";
import { type PageState, pageState } from "../surfaces/page-state.ts";
import type { NativeWatchable, Watchable } from "../watch.ts";

/** Adds an optimistic action shown while `call` is in flight; returns `call` (see `TuiScope.optimistic`). */
export type OptimisticAdd<A> = <R>(action: A, call: Promise<R>) => Promise<R>;

/** A component's scope: what it holds and follows, until `dispose`. */
export class TuiScope<P extends Principal = Principal> {
	readonly #host: Host<P>;
	readonly #changed: () => void;
	readonly #abort = new AbortController();
	readonly #releases: (() => void)[] = [];
	/**
	 * The reference states it follows: one watch each, however often `hold` and `live` ask. Weak: a reference released
	 * by its own holder is not kept by a scope that read it.
	 */
	readonly #states = new WeakSet<LiveRef["state"]>();

	constructor(host: Host<P>, changed: () => void) {
		this.#host = host;
		this.#changed = changed;
	}

	/** A reference to `Type` with `params`, held until `dispose`; its state changes call `changed`. */
	hold<C extends Contract>(Type: C, params: ParamsOf<C>): Reference<C> {
		const held = this.#host.hold(Type, params, this.#context());
		this.#releases.push(() => held.release());
		this.#follow(held.state);
		return held;
	}

	/**
	 * A reader of `ref` as React's `useLive` returns it (`liveGrant`); `ref`'s state is followed until `dispose`, so a
	 * rebind (another `granted`, slice 15 §1.5) calls `changed`. True of the redraw that read it, not across an `await`.
	 */
	live<R extends LiveRef>(ref: R): () => R | undefined {
		this.#follow(ref.state);
		return () => (liveGrant(ref) === undefined ? undefined : ref);
	}

	/**
	 * Follows `source` (a member, a derive, `ref.state`) until `dispose`: its changes call `changed`. Returns a reader of
	 * its current value (`undefined` while it has none: nothing throws in a redraw).
	 */
	watch<T>(source: Watchable<T> | NativeWatchable<T>): () => T | undefined {
		source.watch(this.#context()).then(
			(watch) => {
				// Disposed while the watch was made: the abort stopped it, nothing to follow.
				if (this.#abort.signal.aborted) return;
				(watch.start as (listener: () => Promise<void>) => void)(async () => {
					if (!this.#abort.signal.aborted) this.#changed();
				});
				// The value it acquired may be newer than what was drawn (a reference bound since): draw it.
				this.#changed();
			},
			// Disposed (or the source ended) before the watch started: nothing to follow.
			() => {},
		);
		return () => {
			try {
				return source.value;
			} catch {
				return undefined;
			}
		};
	}

	/**
	 * Subscribes `listener` to event member `member` (a reference's, decision "Events: fire-and-forget members") until
	 * `dispose`. Events call `listener` only, never `changed`: the listener decides what redraws.
	 */
	on<T>(member: EventMember<T>, listener: (event: { readonly value: T; readonly at: number }) => void): void {
		// Rejected only once released or disposed: nothing to follow then.
		member.on(listener, this.#context()).catch(() => {});
	}

	/**
	 * Registry `R`'s composed value, followed until `dispose`; a reader, `undefined` until it is usable. A value usable now
	 * (`host.usableRegistry`) is read at once, so the first draw has it; otherwise it comes once usable (`host.registry`).
	 */
	registry<C, V>(R: Registry<C, V>): () => V | undefined {
		const now = this.#host.usableRegistry(R);
		if (now !== undefined) return this.watch(now);
		let read: () => V | undefined = () => undefined;
		this.#host.registry(R, this.#context()).then(
			(value) => {
				read = this.watch(value);
				if (!this.#abort.signal.aborted) this.#changed();
			},
			() => {},
		);
		return () => read();
	}

	/**
	 * `read` with optimistic values, as React's `useOptimistic`: `add(action, call)` returns `call` and, until every call
	 * added so settled, the reader shows `reduce(current, action)` applied over `read`'s value for each action in flight,
	 * in order (without `reduce`, the last action is the value); then `read`'s again. `pending` says a call is in flight.
	 * Each change calls `changed`. A call over a link settles after the changes its answering host committed before
	 * answering (decision "A call's answer follows its state"), so the value shown next is the real one. A rejected
	 * call is its caller's to handle (React leaves it to the transition); its action goes as a resolved one's does.
	 */
	optimistic<T>(read: () => T): readonly [read: () => T, add: OptimisticAdd<T>, pending: () => boolean];
	optimistic<T, A>(
		read: () => T,
		reduce: (current: T, action: A) => T,
	): readonly [read: () => T, add: OptimisticAdd<A>, pending: () => boolean];
	optimistic<T, A>(
		read: () => T,
		// Without `reduce` the first overload makes the action a `T`: the last one is the value.
		reduce: (current: T, action: A) => T = (_current, action) => action as unknown as T,
	): readonly [read: () => T, add: OptimisticAdd<A>, pending: () => boolean] {
		// Kept until every call settled, as React keeps the updates of transitions still in flight.
		let actions: A[] = [];
		let pending = 0;
		const redraw = (): void => {
			if (!this.#abort.signal.aborted) this.#changed();
		};
		const settled = (): void => {
			if (--pending === 0) actions = [];
			redraw();
		};
		const add = <R>(action: A, call: Promise<R>): Promise<R> => {
			actions = [...actions, action];
			pending++;
			// Its caller handles a rejection of `call`; this only follows it.
			call.then(settled, settled);
			redraw();
			return call;
		};
		// The value shown is computed again only when `read`'s value or the actions changed: a redraw reading it often
		// gets the same value (by identity) until then.
		let last: { base: T; actions: A[]; value: T } | undefined;
		const shown = (): T => {
			const base = read();
			if (pending === 0) return base;
			if (last?.base !== base || last.actions !== actions)
				last = { base, actions, value: actions.reduce(reduce, base) };
			return last.value;
		};
		return [shown, add, () => pending > 0];
	}

	/**
	 * The host's page state at `key`, kept for the terminal's life, not the scope's (a new key starts at `initial`); its
	 * changes call `changed` until `dispose`.
	 */
	pageState<T>(key: string, initial: T): PageState<T> {
		const state = pageState(this.#host, key, initial);
		// A closure of its own: two scopes may share one `changed`, and subscribers are a set of functions.
		this.#releases.push(state.subscribe(() => this.#changed()));
		return state;
	}

	/**
	 * `messages` in the host's language as it is at each call (the first catalog before the host follows one); a change
	 * of the locale or a translation calls `changed` until `dispose`.
	 */
	messages<N extends string, M>(messages: Messages<N, M>): Translator<N, M> {
		const language = hostLanguage(this.#host);
		this.#releases.push(language.subscribe(() => this.#changed()));
		let bound: { readonly language: Language | undefined; readonly t: PlainTranslator } | undefined;
		const current = (): PlainTranslator => {
			const now = language.read();
			// A translator's overloads are one function's, keyed by the catalog's shape: called here as that function.
			if (bound === undefined || bound.language !== now) {
				bound = { language: now, t: messages.in(now) as unknown as PlainTranslator };
			}
			return bound.t;
		};
		const t: PlainTranslator = Object.assign((key: string, ...args: unknown[]) => current()(key, ...args), {
			render: (message: MessageData) => current().render(message),
		});
		return t as unknown as Translator<N, M>;
	}

	/** Follows the reference state `state` until `dispose`, once. */
	#follow(state: LiveRef["state"]): void {
		if (this.#states.has(state)) return;
		this.#states.add(state);
		this.watch(state);
	}

	/** Releases every reference and ends every watch; `changed` is not called after it. */
	dispose(): void {
		this.#abort.abort();
		for (const release of this.#releases.splice(0)) release();
	}

	/** The context of the scope's work: aborted at `dispose`. */
	#context() {
		return withAbortSignal(this.#abort.signal, BACKGROUND_CONTEXT);
	}
}

/** A translator as the function it is: any key, any arguments. */
type PlainTranslator = ((key: string, ...args: unknown[]) => string) & { render(message: MessageData): string };
