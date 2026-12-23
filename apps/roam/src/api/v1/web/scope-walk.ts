// The page's command scopes and the walk through them (target §21, "Commands and keys"): a scope is a part of the page
// handlers belong to (the page, the main area, a view, a pane, a sheet, a popup), each with its parent (the enclosing
// scope as React nests them, so a part drawn in a portal keeps its place) and a map from command id to the handlers
// mounted in it. A key press starts at the focus's scope (its nearest element marked `data-command-scope`, found
// through a `WeakMap` by element), with nothing focused at the main scope (the chrome's main area) and from there down
// its default children (a scope's default child is the part a press with nothing focused inside it continues into:
// the view the page host draws, the host's focused pane) to the innermost one, or at the topmost overlay's when the
// start is not inside it, and walks outwards: a modal scope's parent is the page-level scope, never
// the view under it, and the page-level scope is skipped while an app keeps the reader in (`usePageCommands(false)`).
// The open overlays are kept in nesting order: an overlay opened inside another comes after it, also when both mount in
// one commit (React mounts the inner one first). `commandsAt` is the same walk collecting every handler, for the
// command menu's list. Per window: its page-level and main scopes, its open overlays (newest last) and the page-level
// switch, and its watchers, told once per turn anything of it changed (`changed`, `watchScopes`: the command menu lists
// commands that mount after it opened). Nothing here allocates per render or per key press but the walk's own steps.
// Browser only.

import type { CommandResult } from "./commands.ts";

/** A scope: its kind and name (the key log names it), its parent and its handlers by command id, newest last. */
export type Scope = {
	readonly kind: ScopeKind;
	readonly name: string;
	readonly parent: Scope | undefined;
	/** A control key pressed inside (Ctrl+C) is the content's, but for the handlers in this scope and inside it. */
	readonly keeps: boolean;
	readonly handlers: Map<string, Handler[]>;
	/** The parts a press with nothing focused inside this scope continues into, newest last (the last counts). */
	readonly defaults: Scope[];
};

/**
 * What a scope is: the page-level one, the main area's, an overlay's (modal), a view's (its parent's default child),
 * or any other part's.
 */
export type ScopeKind = "page" | "main" | "overlay" | "view" | "part";

/**
 * One mounted handler: calls the component's latest function with a press's or the menu's args; once its component
 * unmounted it runs nothing (the menu may hold it from an opening before).
 */
export type Handler = { readonly run: (args: unknown) => CommandResult };

/**
 * An open overlay: a popup open (`usePopup`) or a modal scope mounted on its own (a sheet's frame); `scope` is the
 * overlay's modal scope once it drew one (a wrapped popup's), `undefined` for a popup that draws none.
 */
export type Overlay = { scope: Scope | undefined };

/** One window's scopes. */
export type PageScopes = {
	page: Scope | undefined;
	main: Scope | undefined;
	/** The open overlays in nesting order, newest last: the last is the topmost. */
	readonly overlays: Overlay[];
	/** The last Back or Forward: an earlier press must not open a popup on the new entry. */
	traversed: number;
	/** How many mounted components switch the page-level scope off. */
	pageOff: number;
	/** Counts the changes told so far (`watchCommands`'s), one per turn holding any. */
	version: number;
	/** Whether a turn's change is already queued to be told. */
	queued: boolean;
	readonly listeners: Set<() => void>;
};

/**
 * Each window's scopes, gone with its window. Per window, not per host: a page has one window and one host, and the
 * page stand-ins open a window per page, so nothing of one page's scopes reaches the next.
 */
const byWindow = new WeakMap<Window, PageScopes>();

/** `window`'s scopes, made at the first use. */
export function scopesOf(window: Window): PageScopes {
	const found = byWindow.get(window);
	if (found !== undefined) return found;
	const scopes: PageScopes = {
		page: undefined,
		main: undefined,
		overlays: [],
		traversed: -1,
		pageOff: 0,
		version: 0,
		queued: false,
		listeners: new Set(),
	};
	byWindow.set(window, scopes);
	window.addEventListener("popstate", (event) => {
		scopes.traversed = event.timeStamp;
	});
	return scopes;
}

/**
 * Notes a change of `scopes`' handlers, scopes, overlays, default children or switch: told to its watchers once per
 * turn (a mount's many registrations, one change), at the end of the turn; never per render.
 */
export function changed(scopes: PageScopes): void {
	if (scopes.queued) return;
	scopes.queued = true;
	queueMicrotask(() => {
		scopes.queued = false;
		scopes.version += 1;
		for (const listener of scopes.listeners) listener();
	});
}

/** Tells `listener` each turn `scopes` changed (`changed`). Answers its end. */
export function watchScopes(scopes: PageScopes, listener: () => void): () => void {
	scopes.listeners.add(listener);
	return () => scopes.listeners.delete(listener);
}

/** A new scope below `parent`. */
export function newScope(kind: ScopeKind, name: string, parent: Scope | undefined, keeps: boolean): Scope {
	return { kind, name, parent, keeps, handlers: new Map(), defaults: [] };
}

/** The attribute marking a scope's element. */
export const SCOPE_ATTRIBUTE = "data-command-scope";

/** Each marked element's scope, gone with its element. */
const scopeOfElement = new WeakMap<Element, Scope>();

/** Marks `element` as `scope`'s: a press whose focus is in it starts there. Answers the unmark. */
export function markScope(element: Element, scope: Scope): () => void {
	element.setAttribute(SCOPE_ATTRIBUTE, scope.kind);
	scopeOfElement.set(element, scope);
	return () => {
		if (scopeOfElement.get(element) !== scope) return;
		scopeOfElement.delete(element);
		element.removeAttribute(SCOPE_ATTRIBUTE);
	};
}

/**
 * Adds `run` as a handler for `command` to `scope` (one insert), a change of `scopes`. Answers its removal, after which
 * the handler runs nothing, also where something still holds it (the command menu's list).
 */
export function addHandler(
	scopes: PageScopes,
	scope: Scope,
	command: string,
	run: (args: unknown) => CommandResult,
): () => void {
	let live = true;
	const handler: Handler = { run: (args) => (live ? run(args) : undefined) };
	const list = scope.handlers.get(command);
	if (list === undefined) scope.handlers.set(command, [handler]);
	else list.push(handler);
	changed(scopes);
	return () => {
		live = false;
		const now = scope.handlers.get(command);
		if (now === undefined) return;
		const at = now.indexOf(handler);
		if (at !== -1) now.splice(at, 1);
		if (now.length === 0) scope.handlers.delete(command);
		changed(scopes);
	};
}

/** The handler `scope` runs for `command`: its newest mounted one; none without one. */
export function handlerIn(scope: Scope, command: string): Handler | undefined {
	return scope.handlers.get(command)?.at(-1);
}

/**
 * Adds `overlay` to `scopes`' open overlays: before the first one inside it (mounted in the same commit, inner first),
 * else as the topmost. Answers its removal.
 */
export function openOverlay(scopes: PageScopes, overlay: Overlay): () => void {
	const outer = overlay.scope;
	const inner =
		outer === undefined
			? -1
			: scopes.overlays.findIndex((open) => open.scope !== undefined && isWithin(open.scope, outer));
	if (inner === -1) scopes.overlays.push(overlay);
	else scopes.overlays.splice(inner, 0, overlay);
	changed(scopes);
	return () => {
		const at = scopes.overlays.indexOf(overlay);
		if (at !== -1) scopes.overlays.splice(at, 1);
		changed(scopes);
	};
}

/** Whether `scope` lies inside `outer` (one of its parents). */
function isWithin(scope: Scope, outer: Scope): boolean {
	for (let at = scope.parent; at !== undefined; at = at.parent) if (at === outer) return true;
	return false;
}

/** Adds `child` to `parent`'s default children as the one that counts, a change of `scopes`. Answers its removal. */
export function addDefault(scopes: PageScopes, parent: Scope, child: Scope): () => void {
	parent.defaults.push(child);
	changed(scopes);
	return () => {
		const at = parent.defaults.indexOf(child);
		if (at !== -1) parent.defaults.splice(at, 1);
		changed(scopes);
	};
}

/**
 * Where a press whose focus is `focused` starts: its element's nearest scope (the page-level one where it is in none:
 * a popup's portal that draws no scope); with nothing focused (`null`, the body) the main scope's innermost default
 * child (`innermostDefault`), and so for a focus on a scope's own element itself (the main area, a pane's body a press
 * on plain text focused): that scope's innermost default child, the view it shows, whose handlers a press in its
 * content would reach; a focus inside a scope's element (a field, a control, a pane's header button) starts at its
 * nearest scope. With an overlay open and the start not inside the topmost one (a popover that took no focus), the
 * topmost overlay's scope (the page-level one for a popup that draws none). `undefined` with no scope on the page.
 */
export function startScope(
	scopes: PageScopes,
	focused: Element | null,
	overlays: readonly Overlay[] = scopes.overlays,
): Scope | undefined {
	const start =
		focused === null || focused === focused.ownerDocument.body
			? innermostDefault(scopes.main ?? scopes.page)
			: focusStart(focused, scopes);
	const topmost = overlays.at(-1);
	if (topmost === undefined || (topmost.scope !== undefined && isInside(start, topmost.scope))) return start;
	return topmost.scope ?? scopes.page;
}

/** Where a press with `focused` (an element) starts: a scope's own element, its innermost default child; else the nearest. */
function focusStart(focused: Element, scopes: PageScopes): Scope | undefined {
	const own = scopeOfElement.get(focused);
	return own !== undefined ? innermostDefault(own) : (scopeAround(focused) ?? scopes.page);
}

/** `scope`'s default children down to the innermost one (`scope` itself without any). */
function innermostDefault(scope: Scope | undefined): Scope | undefined {
	let at = scope;
	for (let next = at?.defaults.at(-1); next !== undefined; next = next.defaults.at(-1)) at = next;
	return at;
}

/** The scope of the nearest element marked as one, at or around `element`. */
function scopeAround(element: Element): Scope | undefined {
	const marked = element.closest(`[${SCOPE_ATTRIBUTE}]`);
	return marked === null ? undefined : scopeOfElement.get(marked);
}

/** Whether `scope` is `overlay` or inside it (its parents up to the first modal scope). */
function isInside(scope: Scope | undefined, overlay: Scope): boolean {
	for (let at = scope; at !== undefined; at = at.parent) {
		if (at === overlay) return true;
		if (at.kind === "overlay") return false;
	}
	return false;
}

/** The scope a walk goes on to after `scope`: its parent, the page-level scope after a modal one. */
export function nextScope(scope: Scope, scopes: PageScopes): Scope | undefined {
	return scope.kind === "overlay" ? scopes.page : scope.parent;
}

/** Whether a walk skips `scope`: the page-level scope while something switched it off. */
export function skipped(scope: Scope, scopes: PageScopes): boolean {
	return scope.kind === "page" && scopes.pageOff > 0;
}

/** One command handled on a walk: its id, the scope whose handler is the nearest, and that handler. */
export type HandledCommand = { readonly command: string; readonly scope: Scope; readonly handler: Handler };

/**
 * Every command handled on the walk from `focused` (as a press there would start: `startScope`), the nearest handler of
 * each, the nearest scope's first: the command menu's list. `beneath`: the walk as if the overlay of that modal scope
 * and those opened after it were closed (the menu listing what lies under itself, from the focus it remembered).
 */
export function commandsAt(
	focused: Element | null,
	options: { readonly beneath?: Scope } = {},
): readonly HandledCommand[] {
	const scopes = scopesOf(window);
	const { beneath } = options;
	const own = beneath === undefined ? -1 : scopes.overlays.findIndex((overlay) => overlay.scope === beneath);
	const overlays = own === -1 ? scopes.overlays : scopes.overlays.slice(0, own);
	const handled = new Map<string, HandledCommand>();
	for (let scope = startScope(scopes, focused, overlays); scope !== undefined; scope = nextScope(scope, scopes)) {
		if (skipped(scope, scopes)) continue;
		for (const command of scope.handlers.keys()) {
			const handler = handlerIn(scope, command);
			if (handler !== undefined && !handled.has(command)) handled.set(command, { command, scope, handler });
		}
	}
	return [...handled.values()];
}
