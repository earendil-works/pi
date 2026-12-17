// React bindings (slice 11 §3, decision "Slice 11, P7"; p2's `useObject`, `useReadable`, `useRegistry`): a host in
// context, references held for a component's life, watchables read with `useSyncExternalStore`, a reference read
// while it is live (`useLive`), event members subscribed while mounted, page state kept for the host's life, and a plugin's messages
// in the host's language. A component unmounted by a reload has not left (design §21): its releases are plain
// releases, presence is the app's. A component of a reloaded plugin is a new function and remounts, its `useState`
// starting over; what must survive is page state (decision "Tutorial gaps" (1)). A reader that committed a new value
// while the client applied new plugin scripts, or first after, renders twice more in commits of its own, so React keeps
// no snapshot of the replaced code (decision "Retired generations collected after a client reload"); its `t` reads the
// host's language at each call.
// No components, no styling.

import {
	createContext,
	createElement,
	type ReactNode,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useReducer,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { BACKGROUND_CONTEXT, withAbortSignal } from "../context/index.ts";
import type { Contract, EventMember, ParamsOf } from "../contracts/index.ts";
import type { Principal } from "../data/index.ts";
import { canonicalJson } from "../data/principal.ts";
import type { Host, Reference, RefState } from "../host/index.ts";
import type { Registry } from "../registries/index.ts";
import { hostLanguage, type Messages, type Translator } from "../surfaces/index.ts";
import { type LiveRef, liveGrant } from "../surfaces/live.ts";
import { pageState } from "../surfaces/page-state.ts";
import { reloadState } from "../surfaces/reloads.ts";
import type { NativeWatchable, Watchable } from "../watch.ts";
import { watchStore } from "./stores.ts";

/** The host components use, given by `HostProvider`. */
const HostContext = createContext<Host<Principal> | undefined>(undefined);

/** Gives `host` to the components below. */
export function HostProvider<P extends Principal>(props: { readonly host: Host<P>; readonly children?: ReactNode }) {
	// Components hold for the app's principal type: the context keeps it as the host was given.
	return createElement(HostContext.Provider, { value: props.host as unknown as Host<Principal> }, props.children);
}

/** The host `HostProvider` gives; throws outside one. */
export function useHost<P extends Principal = Principal>(): Host<P> {
	const host = useContext(HostContext);
	if (host === undefined) throw new Error("useHost: no HostProvider above this component");
	return host as unknown as Host<P>;
}

/**
 * A reference to `Type` with `params`, held while the component is mounted and released when it unmounts or its params
 * change (compared by value); `undefined` before its first hold (the first render).
 */
export function useHold<C extends Contract>(Type: C, params: ParamsOf<C>): Reference<C> | undefined {
	const host = useHost();
	const key = canonicalJson(params as never, BACKGROUND_CONTEXT);
	const [held, setHeld] = useState<{ readonly key: string; readonly ref: Reference<C> } | undefined>(undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` is `params` by value: an inline object must not re-hold.
	useEffect(() => {
		const ref = host.hold(Type, params, BACKGROUND_CONTEXT);
		setHeld({ key, ref });
		return () => ref.release();
	}, [host, Type, key]);
	return held !== undefined && held.key === key ? held.ref : undefined;
}

/** The current value of `watchable` (a state member, a derive), re-rendering on change; `undefined` while it has none. */
export function useWatch<T>(watchable: Watchable<T> | NativeWatchable<T> | undefined): T | undefined {
	const store = useMemo(() => watchStore(watchable), [watchable]);
	const value = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
	useSettled(value);
	return value;
}

/**
 * Subscribes to event member `member` (a reference's, decision "Events: fire-and-forget members") while the component
 * is mounted: each event calls the latest `listener` (a new function per render does not subscribe again); nothing
 * without a member. Events re-render nothing by themselves: the listener decides.
 */
export function useEvents<T>(
	member: EventMember<T> | undefined,
	listener: (event: { readonly value: T; readonly at: number }) => void,
): void {
	const latest = useRef(listener);
	// At the commit (a layout effect, not a passive one): an event delivered between a render's commit and its passive
	// effects (the event flush is a microtask) already calls that render's listener.
	useLayoutEffect(() => {
		latest.current = listener;
	});
	useEffect(() => {
		if (member === undefined) return;
		const abort = new AbortController();
		// Rejected only once released or aborted: nothing to follow then.
		member.on((event) => latest.current(event), withAbortSignal(abort.signal, BACKGROUND_CONTEXT)).catch(() => {});
		return () => abort.abort();
	}, [member]);
}

/**
 * Registry `R`'s composed value on the component's host, re-rendering on change; `undefined` until it is usable, and
 * with no registry to read (`R` undefined). A value usable when the component renders is there in its first render
 * (`host.usableRegistry`); otherwise it comes once usable (`host.registry`). A value read for another registry or host
 * is never this one's: a component whose `R` changes sees `undefined` until the new one's value is usable, never the
 * old one's.
 */
export function useRegistry<C, V>(R: Registry<C, V> | undefined): V | undefined {
	const host = useHost();
	// Read when `R` or the host changes, not per render: once watched, a value stays watched (a later failure shows
	// `undefined` through the snapshot, its recovery re-renders), as a value the wait below gave does.
	const now = useMemo(() => (R === undefined ? undefined : host.usableRegistry(R)), [host, R]);
	const [read, setRead] = useState<
		{ readonly host: Host; readonly R: Registry<C, V>; readonly value: NativeWatchable<V> } | undefined
	>(undefined);
	useEffect(() => {
		if (R === undefined || now !== undefined) return;
		const abort = new AbortController();
		host.registry(R, withAbortSignal(abort.signal, BACKGROUND_CONTEXT)).then(
			(value) => setRead({ host, R, value }),
			() => {},
		);
		return () => abort.abort();
	}, [host, R, now]);
	return useWatch(now ?? (read !== undefined && read.R === R && read.host === host ? read.value : undefined));
}

/** The state of `ref` (loading, live, failed, ended), re-rendering on change; `undefined` without a reference. */
export function useRefState(ref: { readonly state: NativeWatchable<RefState> } | undefined): RefState | undefined {
	return useWatch(ref?.state);
}

/**
 * `ref` while it is live, and while it loads again after it last settled live (a rebind, a link drop: the tools stay
 * up, calls park); else `undefined` (no reference, its first load, failed or denied, ended). Re-renders when that or
 * its `granted` changes (slice 15 §1.5), so grantable members come and go in the same render. `useRefState` says why
 * there is none. True of the render that read it, not across an `await`.
 */
export function useLive<R extends LiveRef>(ref: R | undefined): R | undefined {
	const store = useMemo(() => watchStore(ref?.state), [ref]);
	// The snapshot is the grant, not the state: live with one grant, then live with another, is one `live` to React
	// when the loading between them was never rendered.
	const snapshot = (): ReadonlySet<string> | undefined => liveGrant(ref);
	const granted = useSyncExternalStore(store.subscribe, snapshot, snapshot);
	return granted === undefined ? undefined : ref;
}

/**
 * A value the page keeps under `key` for its host's life, not the component's, with its setter (`useState`'s pair): a
 * component remounted by a plugin reload, a new function, finds what it had; a new key starts at `initial`. Any value
 * (it never crosses a link); gone with the page.
 */
export function usePageState<T>(key: string, initial: T): readonly [T, (value: T) => void] {
	const state = pageState(useHost(), key, initial);
	const value = useSyncExternalStore(state.subscribe, state.read, state.read);
	useSettled(value);
	return [value, state.set];
}

/**
 * `messages` in the language of the component's host (the user's pick, else the device's, matched against the
 * catalogs), with its locale; re-renders when the locale or a translation changes. `t` and `t.render` read the host's
 * language at each call (`t.reading`): one kept past a change (a mount's callback) renders the current language and
 * keeps none; a new `t` comes with each language, so memoized children see the change. Before the host follows a
 * language (`startPage` does), `t` renders the first catalog and `locale` is `undefined`.
 */
export function useMessages<N extends string, M>(
	messages: Messages<N, M>,
): { readonly t: Translator<N, M>; readonly locale: string | undefined } {
	const state = hostLanguage(useHost());
	const language = useSyncExternalStore(state.subscribe, state.read, state.read);
	useSettled(language);
	const locale = language?.locale;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new `t` per language, though `t` reads it itself.
	return useMemo(() => ({ t: messages.reading(state.read), locale }), [messages, state, language]);
}

/**
 * What a reader saw last: its host, its committed value, the host's reload revision it settled at, the settling commits
 * still owed.
 */
type Seen = { host: Host<Principal>; value: unknown; revision: number; owed: number };

/** Moves a settle on: one more commit. */
const step = (count: number): number => count + 1;

/**
 * After the component committed a new `value` while its host's client applied new plugin scripts, or first after the
 * apply ended (a restarted object's contributions may follow it), re-renders it twice, each in a commit of its own:
 * React keeps a component's previous render (its alternate: hook state, effects, the children it removed) until it
 * rendered twice more, and a retired plugin's code in it would keep that generation. Driven by the component's own
 * commits (no timers); refs move only in effects, so an aborted render or StrictMode's second run changes nothing, and
 * its effect runs only when the value, the host or the revision changed, or a settling commit came.
 * Chord's readers (`useWatch`, `useRegistry`, `useMessages`, `usePageState`) call it; an app's own reader of a host
 * value that may carry plugin code (a language, a composed registry value) calls it with the value it rendered: the
 * stable snapshot itself (what `useSyncExternalStore` returned), never a wrapper made per render, which (compared with
 * `Object.is`) would count as a new value at every render and settle again and again while an apply is under way.
 */
export function useSettled(value: unknown): void {
	// No host above (a reader used outside a `HostProvider`): no reloads to settle.
	const host = useContext(HostContext);
	// The revision `value` was rendered at: a mount's effect may run after an apply moved it.
	const rendered = host === undefined ? undefined : reloadState(host).read().revision;
	const [ticks, settle] = useReducer(step, 0);
	const seen = useRef<Seen | undefined>(undefined);
	// Only after a new value, host or revision, or a settling commit (`ticks`): every branch that acts follows one.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `ticks` runs it after each settling commit, for the next.
	useEffect(() => {
		if (host === undefined || rendered === undefined) return;
		const reloads = reloadState(host).read();
		const last = seen.current;
		// Mounted, or moved to another host (whose reloads are its own): nothing replaced to settle.
		if (last === undefined || last.host !== host) {
			seen.current = { host, value, revision: rendered, owed: 0 };
			return;
		}
		// React's own snapshot identity: a stable `NaN` is no change.
		if (!Object.is(last.value, value)) {
			last.value = value;
			if (reloads.applying || last.revision !== reloads.revision) {
				last.revision = reloads.revision;
				last.owed = 2;
			}
		}
		if (last.owed > 0) {
			last.owed -= 1;
			settle();
		}
	}, [host, value, rendered, ticks]);
}
