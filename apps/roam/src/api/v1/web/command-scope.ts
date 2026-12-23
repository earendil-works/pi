// Command scopes and handlers in React (target §21, "Commands and keys"): `CommandScope` renders a box-less element
// marked as a scope and gives it to the components below it, `useCommand` mounts a handler in the nearest scope (one
// insert at mount, one delete at unmount; the handler kept in a ref, so a re-render registers nothing), and
// `usePageCommands(false)` switches the page-level scope off while mounted. The base and the built-ins make the scopes
// plugin authors never write: the page-level one (`PageCommandScope`, the page's entry), the main one and the overlays'
// on an element of their own (`useMainCommandScope`, the chrome's main area; `useOverlayCommandScope`, a sheet's frame
// and the popup wrappers' popups, which take the focus themselves; `CommandScopeProvider` gives it to their content),
// each view the page host or a hosted view draws, its parent's default child (`NamedCommandScope`, named for the key
// log), one scope per pane drawn in two places, its header and its content (`useKeyedCommandScopes`), the host's
// focused pane its parent's default child (`useDefaultCommandScope`): a press with nothing focused goes from the main
// scope down the default children. Content a portal draws outside every scope's element (a title bar item, a
// drawer) marks its root with the scope it belongs to (`CommandScopeMark`, `useCommandScopeMark`), so a press there
// starts in that scope.
// Written with `createElement`: `/v1/web` loads as plain modules. Browser only.

import {
	createContext,
	createElement,
	type ReactNode,
	useCallback,
	useContext,
	useLayoutEffect,
	useMemo,
	useRef,
	useSyncExternalStore,
} from "react";
import type { Command, CommandResult } from "./commands.ts";
import { KeyHint } from "./pending-key.ts";
import {
	addDefault,
	addHandler,
	changed,
	markScope,
	newScope,
	type Overlay,
	openOverlay,
	type PageScopes,
	type Scope,
	type ScopeKind,
	scopesOf,
	watchScopes,
} from "./scope-walk.ts";

/** The scope the components below belong to; none outside the page's (a component rendered alone). */
const ScopeContext = createContext<Scope | undefined>(undefined);

/**
 * A scope: the handlers below it belong to it. `modal`: an overlay (the walk from inside goes on to the page-level
 * scope, not to the view under it). `keeps: "control-keys"`: a key that types a control character (Ctrl+C, Ctrl+_)
 * pressed inside is the content's, but for the handlers inside it (a terminal's program gets it); every other key
 * reaches the page's commands as anywhere.
 */
export function CommandScope(props: {
	readonly modal?: true;
	readonly keeps?: "control-keys";
	readonly children: ReactNode;
}): ReactNode {
	const kind = props.modal === true ? "overlay" : "part";
	const keeps = props.keeps === "control-keys";
	const name = kind === "overlay" ? "overlay" : keeps ? "kept" : "scope";
	return createElement(BoxScope, { kind, name, keeps }, props.children);
}

/**
 * A view's scope, named for the key log (by the view's id): what the host of a view or an app renders. It makes itself
 * its parent's default child while mounted, the newest mounted winning: a press with nothing focused inside the parent
 * continues into it. A host showing several views side by side gives each a parent scope of its own (as the panes do)
 * or chooses with `useDefaultCommandScope`.
 */
export function NamedCommandScope(props: { readonly name: string; readonly children?: ReactNode }): ReactNode {
	return createElement(BoxScope, { kind: "view", name: props.name, keeps: false }, props.children);
}

/**
 * Makes `scope` (a part the caller draws, its host's focused pane) the surrounding scope's default child while mounted:
 * a press with nothing focused inside the surrounding scope continues into it. `undefined`: none.
 */
export function useDefaultCommandScope(scope: ElementCommandScope | undefined): void {
	const parent = useContext(ScopeContext);
	const child = scope?.scope;
	useLayoutEffect(
		() => (parent === undefined || child === undefined ? undefined : addDefault(scopesOf(window), parent, child)),
		[parent, child],
	);
}

/**
 * The page-level scope, with the hint of a pending two-step key: the page's entry renders it around everything (a
 * component test's page too).
 */
export function PageCommandScope(props: { readonly children: ReactNode }): ReactNode {
	return createElement(BoxScope, { kind: "page", name: "page", keeps: false }, props.children, createElement(KeyHint));
}

/** A box-less element's style. */
const CONTENTS = { display: "contents" } as const;

/** A scope on a box-less element of its own (`display: contents`), so the layout around it stays as it was. */
function BoxScope(props: {
	readonly kind: ScopeKind;
	readonly name: string;
	readonly keeps: boolean;
	readonly children?: ReactNode;
}): ReactNode {
	const own = useOwnScope(props.kind, props.name, props.keeps, undefined);
	return createElement(
		CommandScopeProvider,
		{ scope: own },
		createElement("div", { ref: own.ref, style: CONTENTS }, props.children),
	);
}

/** A scope on an element its owner draws (`ref`), and what its children get through `CommandScopeProvider`. */
export type ElementCommandScope = {
	readonly scope: Scope;
	/** Marks an element as the scope's (a ref callback: its cleanup unmarks it). */
	readonly ref: (element: Element | null) => (() => void) | undefined;
};

/**
 * The main scope on the chrome's main area, its own element: a press with nothing focused starts at its innermost
 * default child (the view or app the page host draws, its focused pane).
 */
export function useMainCommandScope(): ElementCommandScope {
	return useOwnScope("main", "main", false, undefined);
}

/**
 * For an overlay drawing its modal scope on its popup's own element (a sheet's frame, a row's sheet), which takes the
 * focus itself, instead of `CommandScope`'s extra one: an overlay of its own while mounted.
 */
export function useOverlayCommandScope(): ElementCommandScope {
	return useOwnScope("overlay", "overlay", false, undefined);
}

/** For a popup wrapper's popup: the modal scope of `overlay`, its popup's (`usePopup`), on the popup's own element. */
export function usePopupCommandScope(overlay: Overlay | undefined): ElementCommandScope {
	return useOwnScope("overlay", "overlay", false, overlay);
}

/** Gives `scope` to the components below. */
export function CommandScopeProvider(props: {
	readonly scope: ElementCommandScope;
	readonly children?: ReactNode;
}): ReactNode {
	return createElement(ScopeContext, { value: props.scope.scope }, props.children);
}

/**
 * Content a portal draws outside every scope's element (a drawer, a sheet's section) in a box-less element marked with
 * the scope it belongs to, the surrounding one (no scope of its own): a press whose focus is in it starts there.
 */
export function CommandScopeMark(props: { readonly children?: ReactNode }): ReactNode {
	return createElement("div", { ref: useCommandScopeMark(), style: CONTENTS }, props.children);
}

/**
 * The ref marking the root element of content a portal draws outside every scope's element (a title bar item) with the
 * surrounding scope, as `CommandScopeMark` does, for a root of its own.
 */
export function useCommandScopeMark(): (element: Element | null) => (() => void) | undefined {
	const scope = useContext(ScopeContext);
	return useCallback(
		(element: Element | null) => (element === null || scope === undefined ? undefined : markScope(element, scope)),
		[scope],
	);
}

/**
 * For a host drawing one part in two places apart in the tree (a pane's header and its content): a scope per key below
 * the nearest one, named `<prefix> <key>`, the same object while the key is among `keys` (and the parent stays). Each
 * place gives it to its content (`CommandScopeProvider`) and marks its element (`ref`). The answer takes a key among
 * `keys`, and is the same function while they are the same names (in any array).
 */
export function useKeyedCommandScopes(prefix: string, keys: readonly string[]): (key: string) => ElementCommandScope {
	const parent = useContext(ScopeContext);
	// The scopes the last committed render derived: the callers pass a new array at each render, so a render derives
	// new ones only where the names changed, keeping each kept key's scope.
	const committed = useRef<KeyedScopes | undefined>(undefined);
	const last = committed.current;
	const below =
		last !== undefined && last.parent === parent && last.prefix === prefix && sameKeys(last.byKey, keys)
			? last
			: keyedScopes(parent, prefix, keys, last);
	useLayoutEffect(() => {
		committed.current = below;
	}, [below]);
	// A key among `keys` (the answer's contract): its scope was derived above.
	return useCallback((key: string) => below.byKey.get(key)!, [below]);
}

/** The scopes per key of one parent and prefix. */
type KeyedScopes = {
	readonly parent: Scope | undefined;
	readonly prefix: string;
	readonly byKey: ReadonlyMap<string, ElementCommandScope>;
};

/** Whether `byKey` holds exactly the names `keys`. */
function sameKeys(byKey: ReadonlyMap<string, ElementCommandScope>, keys: readonly string[]): boolean {
	return byKey.size === keys.length && keys.every((key) => byKey.has(key));
}

/** The scopes of `keys` below `parent`, each kept from `last` where it had it for the same parent and prefix. */
function keyedScopes(
	parent: Scope | undefined,
	prefix: string,
	keys: readonly string[],
	last: KeyedScopes | undefined,
): KeyedScopes {
	const kept = last !== undefined && last.parent === parent && last.prefix === prefix ? last.byKey : undefined;
	const byKey = new Map<string, ElementCommandScope>();
	for (const key of keys)
		byKey.set(key, kept?.get(key) ?? elementScope(newScope("part", `${prefix} ${key}`, parent, false)));
	return { parent, prefix, byKey };
}

/** `scope` with the ref marking an element as its. */
function elementScope(scope: Scope): ElementCommandScope {
	return { scope, ref: (element) => (element === null ? undefined : markScope(element, scope)) };
}

/**
 * A scope of `kind` below the nearest one, held while mounted: the page-level and main ones as the window's, a modal
 * one as `overlay`'s (a popup's) or as an overlay of its own.
 */
function useOwnScope(kind: ScopeKind, name: string, keeps: boolean, overlay: Overlay | undefined): ElementCommandScope {
	const parent = useContext(ScopeContext);
	const scope = useMemo(() => newScope(kind, name, parent, keeps), [kind, name, parent, keeps]);
	useLayoutEffect(() => registerScope(scopesOf(window), scope, overlay), [scope, overlay]);
	return useMemo(() => elementScope(scope), [scope]);
}

/** Holds `scope` in its window's scopes while mounted (see `useOwnScope`); answers its release. */
function registerScope(scopes: PageScopes, scope: Scope, overlay: Overlay | undefined): (() => void) | undefined {
	switch (scope.kind) {
		case "page":
			scopes.page = scope;
			changed(scopes);
			return () => {
				if (scopes.page === scope) scopes.page = undefined;
				changed(scopes);
			};
		case "main":
			scopes.main = scope;
			changed(scopes);
			return () => {
				if (scopes.main === scope) scopes.main = undefined;
				changed(scopes);
			};
		case "overlay":
			if (overlay === undefined) return openOverlay(scopes, { scope });
			overlay.scope = scope;
			changed(scopes);
			return () => {
				if (overlay.scope === scope) overlay.scope = undefined;
				changed(scopes);
			};
		case "view":
			return scope.parent === undefined ? undefined : addDefault(scopes, scope.parent, scope);
		case "part":
			return undefined;
	}
}

/**
 * Runs `handler` for `command` while this component is mounted, in its nearest scope; `undefined`: no handler now (the
 * reader can't, nothing to act on). Registered at mount, removed at unmount (a handler something still holds then runs
 * nothing); the handler is kept in a ref each render, so a re-render registers nothing.
 */
export function useCommand<A>(command: Command<A>, handler: ((args: A) => CommandResult) | undefined): void {
	const scope = useContext(ScopeContext);
	const latest = useRef(handler);
	useLayoutEffect(() => {
		latest.current = handler;
	});
	const present = handler !== undefined;
	useLayoutEffect(() => {
		if (scope === undefined || !present) return;
		// A key's args were checked against the command's schema at the press: they are the command's `A`.
		return addHandler(scopesOf(window), scope, command.id, (args) => latest.current?.(args as A));
	}, [scope, command.id, present]);
}

/**
 * A number that changes once per turn in which the page's commands changed (a handler mounted or removed, a scope or an
 * overlay came or went): what a list of `commandsAt` is computed again for (the command menu, opened before the app
 * drew). One subscription per caller; nothing per render.
 */
export function useCommandsVersion(): number {
	const scopes = scopesOf(window);
	const subscribe = useCallback((listener: () => void) => watchScopes(scopes, listener), [scopes]);
	return useSyncExternalStore(subscribe, () => scopes.version);
}

/** Switches the page-level scope off while mounted with `false` (the chrome's frame calls it for `useChrome(false)`). */
export function usePageCommands(enabled: boolean): void {
	useLayoutEffect(() => {
		if (enabled) return;
		const scopes = scopesOf(window);
		scopes.pageOff += 1;
		changed(scopes);
		return () => {
			scopes.pageOff -= 1;
			changed(scopes);
		};
	}, [enabled]);
}
