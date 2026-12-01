// p4's API v1 for web facets (`@earendil-works/p4/v1/web`): Chord's React bindings, the page's one slot (`PageRoot`,
// the chrome plugin's), the connection state, the components plugins offer each other as typed tokens
// (`defineComponent`, `Components`, `useComponent`), the page's route (`Target`, `Route`, `useRoute`, `targetPath`,
// `navigate`, `redirect`), and the icons p4 offers. The built-in plugins' web contracts (target-api.md §2, §18): the
// things layer's (`thingPage`, `pluginTitle`, its hooks and props); later items add theirs. Browser only.

/// <reference path="./css.d.ts" />

import { type ConnectionState, defineRegistry, type TableItem } from "@earendil-works/chord";
import { useRegistry } from "@earendil-works/chord/react";
import {
	type ComponentType,
	createElement,
	type FunctionComponent,
	type ReactNode,
	useEffect,
	useMemo,
	useSyncExternalStore,
} from "react";
import { BACKGROUND_CONTEXT, reportError } from "./index.ts";

export * from "@earendil-works/chord/react";
// The icons p4 offers web facets, by name: Elanor's whole set would weigh 695 KB gzipped in every page, so a plugin
// imports icons from here (one outside the set fails its type check) and a new one is an API addition.
export {
	AddIcon,
	AppsIcon,
	ArchiveIcon,
	ArrowBackIcon,
	BuildIcon,
	CancelIcon,
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	CloseIcon,
	CloudIcon,
	CodeIcon,
	ComputerIcon,
	ContentCopyIcon,
	DarkModeIcon,
	DeleteIcon,
	DescriptionIcon,
	EditIcon,
	ErrorIcon,
	ExpandLessIcon,
	ExpandMoreIcon,
	FolderIcon,
	GroupIcon,
	HistoryIcon,
	HowToVoteIcon,
	InfoIcon,
	KeyboardArrowDownIcon,
	KeyboardArrowUpIcon,
	KeyIcon,
	LightModeIcon,
	LinkIcon,
	LogoutIcon,
	MenuIcon,
	MoreHorizIcon,
	MoreVertIcon,
	PersonAddIcon,
	PersonIcon,
	PersonRemoveIcon,
	RefreshIcon,
	SearchIcon,
	SendIcon,
	SettingsIcon,
	SmartToyIcon,
	StopIcon,
	TerminalIcon,
	UnarchiveIcon,
	WarningIcon,
} from "@earendil-works/elanor-icons-react";
// The shapes of a conversation as Durable and pi-ai give them, for views of a transcript (types only: nothing loads).
// pi-ai's `ToolCall` is left out: target-api.md §18 gives that name to a tool card's call.
export type { AssistantMessage, ToolResultMessage, UserMessage } from "@earendil-works/pi-ai";
export type { ConversationView, EntryRecord, LiveState } from "@earendil-works/pi-durable";
export {
	type Action,
	headingOf,
	type InterfaceView,
	type InterfaceViewProps,
	interfaceHeading,
	interfaceViews,
	type ListFrom,
	type ListHold,
	type ListOf,
	type ListScreen,
	type MakeProps,
	type Names,
	pluginTitle,
	SheetFrame,
	type SheetFrameProps,
	type ThingHold,
	type ThingViewProps,
	thingPage,
	useAction,
	useAgentName,
	useChildren,
	useErrorText,
	useGroup,
	useLinkable,
	useLocate,
	useMakeIn,
	useManagedThings,
	useMe,
	useMessageText,
	useNames,
	usePicker,
	useRoots,
	useThing,
	useThings,
	useWorkspace,
	useWorkspacePeople,
	type WorkspacePageParts,
	workspacePage,
} from "../../../plugins/things/contract.web.ts";
export { HELD_LINGER_CAP, HELD_LINGER_MS, useHeld } from "./held.ts";
export { type Sheet, useSheet } from "./sheet.ts";
export { useViewHost, type ViewHost, ViewHostProvider } from "./view-host.ts";

/**
 * The page's root: the one component the base renders inside the page's host (the chrome plugin's: the top bar, the
 * navigator and the route's view). The first by plugin name is used; a second is reported.
 */
export const PageRoot = defineRegistry<ComponentType, ComponentType | undefined>("p4.page-root", { version: 1 });

/** The page's connection to its server, as the base follows it: connecting, connected, or waiting to retry. */
export const PageConnection = defineRegistry<ConnectionState, ConnectionState>("p4.page-connection", { version: 1 });

/** A component a plugin offers others to place, named once, with the props it takes (`defineComponent`). */
export type ComponentToken<Props> = { readonly name: string; readonly "~props"?: (props: Props) => Props };

/**
 * Defines a component (in its plugin's `contract.web.ts`): its name and, by type, its props. The token is a component
 * too: `<Settings target={target} />` renders the implementation `Components` has for it, nothing while none does;
 * `useComponent(Settings)` gives that implementation itself.
 */
export function defineComponent<Props extends object>(name: string): ComponentToken<Props> & FunctionComponent<Props> {
	const Placed = (props: Props): ReactNode => {
		const Component = useComponent(token);
		return Component === undefined ? null : createElement(Component, props);
	};
	// A function's own `name` is the component's; the token's is the registry's key.
	Object.defineProperty(Placed, "name", { value: name });
	Placed.displayName = name;
	const token: ComponentToken<Props> & FunctionComponent<Props> = Placed;
	return token;
}

/** One component and its implementation, as `Components` takes it (`componentOf` makes one with the types checked). */
export type ComponentEntry = { readonly token: ComponentToken<never>; readonly component: ComponentType<never> };

/** `component` as the component `token`: the props are the token's. */
export function componentOf<Props>(token: ComponentToken<Props>, component: ComponentType<Props>): ComponentEntry {
	// A component's props are its token's by construction; the registry keeps them erased.
	return { token, component } as unknown as ComponentEntry;
}

/**
 * The components every plugin offers: a plugin contributes its list; a name taken twice keeps the first by plugin
 * name.
 */
export const Components = defineRegistry<readonly ComponentEntry[], ReadonlyMap<string, TableItem<ComponentEntry>>>(
	"p4.components",
	{ version: 1 },
);

/**
 * The implementation of `token`, or `undefined` while no plugin offers it, and for a token the running page does not
 * have (reported once per mount): a plugin built against a newer API than this page's base, whose token is undefined
 * here.
 */
export function useComponent<Props>(token: ComponentToken<Props>): ComponentType<Props> | undefined {
	const components = useRegistry(Components);
	// Trust boundary: version skew between a plugin and the page's base, which the types cannot see.
	const missing = (token as ComponentToken<Props> | undefined) === undefined;
	useEffect(() => {
		if (missing)
			reportError(
				"p4 web: a component this page's base does not have (restart the server)",
				undefined,
				BACKGROUND_CONTEXT,
			);
	}, [missing]);
	if (missing) return undefined;
	// The entry was registered for this token's name with its props (`componentOf`).
	return components?.get(token.name)?.value.component as ComponentType<Props> | undefined;
}

/**
 * What is displayed (decision 70): a workspace, or a thing, a person or a group as seen from a workspace (a thing's
 * ticks are per place, so a thing is always named with one). The chrome's view draws it (ERNDL-1271).
 */
export type Target =
	| { readonly kind: "workspace"; readonly workspace: string }
	| { readonly kind: "thing"; readonly workspace: string; readonly thing: string }
	| { readonly kind: "person"; readonly workspace: string; readonly person: string }
	| { readonly kind: "group"; readonly workspace: string; readonly group: string };

/**
 * Where the page is (decision 74): the landing (`/`), the person's own page (`/me`), a target (`/w/<workspace>`, with
 * `/t/<thing>`, `/p/<person>` or `/g/<group>`) in a view (`?view=`) or its Settings view (`/settings` right after
 * it), with the rest of the path after the target, the view's own (which pane is focused); or a path that is none of
 * these.
 */
export type Route =
	| { readonly kind: "landing" }
	| { readonly kind: "me" }
	| {
			readonly kind: "target";
			readonly target: Target;
			readonly view: string | undefined;
			readonly settings: boolean;
			readonly rest: readonly string[];
	  }
	| { readonly kind: "unknown" };

/** The page's route, following the browser's history. */
export function useRoute(): Route {
	const at = useSyncExternalStore(subscribe, () => location.pathname + location.search);
	return useMemo(() => routeOf(at), [at]);
}

/** The link of `target`: in `view` (`?view=`), as its Settings view, or with the view's own `rest` after it. */
export function targetPath(
	target: Target,
	options: {
		readonly view?: string | undefined;
		readonly settings?: boolean;
		readonly rest?: readonly string[];
	} = {},
): string {
	const segments = ["w", target.workspace, ...targetSegments(target)];
	if (options.settings === true) segments.push("settings");
	segments.push(...(options.rest ?? []));
	const path = `/${segments.map(encodeURIComponent).join("/")}`;
	return options.view === undefined ? path : `${path}?view=${encodeURIComponent(options.view)}`;
}

/** Goes to `path` without reloading the page: a new history entry, with a key of its own (`useScreenId`). */
export function navigate(path: string): void {
	history.pushState(newEntry(), "", path);
	dispatchEvent(new Event(NAVIGATED));
}

/**
 * Goes to `path` in place of where the page is (a redirect: going back skips the path it left). For a path the page
 * leaves at once, such as `/` going to the person's first workspace: with `navigate` there, going back would land on
 * `/`, which goes forward again, and the person could never go back past it.
 */
export function redirect(path: string): void {
	history.replaceState(newEntry(), "", path);
	dispatchEvent(new Event(NAVIGATED));
}

/**
 * The id of the screen a component is on, for a list's `view` (target §14: each screen keeps its own list ends): the
 * history entry's key. Back to an entry gives its lists the id they had there, so `useHeld` holds them again within
 * its linger with no fetch, and two entries of one address are two screens with their own ends. Components of one
 * screen asking for the same list with the same filters share it (one object, one window: a page more shows in both).
 * A sheet's entry keeps its screen's key (`useSheet`), so a sheet opening changes no list. Every entry `navigate` and
 * `redirect` make has a key; the one the document loaded on has none (`""`), the only such entry.
 */
export function useScreenId(): string {
	return useSyncExternalStore(subscribe, currentEntry);
}

/** The field of `history.state` holding the entry's key. */
const ENTRY = "p4entry";

/** The current entry's key, `""` when it has none (the entry the document loaded on). */
function currentEntry(): string {
	// The history's state is any page code's: a trust boundary.
	const state: unknown = history.state;
	const key = typeof state === "object" && state !== null ? (state as Record<string, unknown>)[ENTRY] : undefined;
	return typeof key === "string" ? key : "";
}

/** A new entry's state: its key. */
function newEntry(): Record<string, string> {
	return { [ENTRY]: newKey() };
}

/** A new entry key: unique for the page's history (it survives reloads). */
function newKey(): string {
	return crypto.randomUUID();
}

/** The segments after `/w/<workspace>` that name `target` inside its workspace. */
function targetSegments(target: Target): string[] {
	switch (target.kind) {
		case "workspace":
			return [];
		case "thing":
			return ["t", target.thing];
		case "person":
			return ["p", target.person];
		case "group":
			return ["g", target.group];
	}
}

/** The event `navigate` dispatches; `popstate` covers back and forward. */
const NAVIGATED = "p4:navigate";

/** Subscribes `changed` to the route's changes. */
function subscribe(changed: () => void): () => void {
	addEventListener("popstate", changed);
	addEventListener(NAVIGATED, changed);
	return () => {
		removeEventListener("popstate", changed);
		removeEventListener(NAVIGATED, changed);
	};
}

/** `at` (a path and its query) as a route. */
function routeOf(at: string): Route {
	const url = new URL(at, "http://page");
	const segments = url.pathname
		.split("/")
		.filter((segment) => segment !== "")
		.map(decodeURIComponent);
	if (segments.length === 0) return { kind: "landing" };
	if (segments.length === 1 && segments[0] === "me") return { kind: "me" };
	const [w, workspace, ...after] = segments;
	if (w !== "w" || workspace === undefined) return { kind: "unknown" };
	const [inner, id, ...rest] = after;
	const target = innerTarget(workspace, inner, id);
	const tail = target.kind === "workspace" ? after : rest;
	const settings = tail[0] === "settings";
	const view = url.searchParams.get("view") ?? undefined;
	return { kind: "target", target, view, settings, rest: settings ? tail.slice(1) : tail };
}

/** The target `/w/<workspace>/<inner>/<id>` names: a thing, a person or a group in it, else the workspace itself. */
function innerTarget(workspace: string, inner: string | undefined, id: string | undefined): Target {
	if (id === undefined) return { kind: "workspace", workspace };
	switch (inner) {
		case "t":
			return { kind: "thing", workspace, thing: id };
		case "p":
			return { kind: "person", workspace, person: id };
		case "g":
			return { kind: "group", workspace, group: id };
		default:
			return { kind: "workspace", workspace };
	}
}
