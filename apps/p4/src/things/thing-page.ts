// A kind's page side (target §5): `thingPage` tells the page how to name, show and make things of a kind,
// `workspacePage` workspaces of a workspace kind (target §8), `pluginTitle` how to head a plugin's kinds in the add
// dialog, and `useThing`/`useWorkspace` hold one thing or workspace by id. What a Settings face shows around a kind's
// own parts (Share, the Manage rows) is the kind's `face` (`ThingFace`, `WorkspaceFace`), an interface's owner's for
// the kinds implementing it (`interfaceHeading`), else derived from the kind (`thingFaceOf`, `workspaceFaceOf`). A kind's views and its Settings part get the
// live reference as the person (`ThingViewProps`): `thingPage` holds it and draws loading and denied itself, so a view
// always has a held reference. Every call of a facet's setup goes into the facet's one contribution to
// `pi.things.pages` (the collector, target §19); the first by plugin name wins a kind, a second is
// reported. Tokens, data and hooks, in the base's page code (`/v1/web`).

import type {
	Contract,
	FacetSelf,
	KindName,
	MessageData,
	ParamsOf,
	PluginName,
	Reference,
	RefState,
	TableItem,
	ThingId,
	ViewId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	type Follow,
	type FollowOptions,
	type LiveRef,
	type RouteShape,
	useHeld,
	useHeldOutcome,
	useLive,
	useRefState,
	useRegistry,
	useWatch,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, createElement, type ReactNode, useCallback } from "react";
import { answerCache } from "../api/v1/web/answer-cache.ts";
import { collect } from "./collect.ts";
import type { MakeProps } from "./hooks.ts";
import type { InterfaceIdentity, ThingInterface } from "./interface.ts";
import type { InterfaceRef } from "./interface-ref.ts";
import type { AnyKind, IdOf, InputOf, KindInfo } from "./kind.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { thingsPlugin } from "./plugin.ts";
import { useErrorText } from "./texts.ts";
import { useThingAs } from "./thing-as-page.ts";
import { type HostedEntry, hostedEntry, type ViewOf, type WorkspaceEntry, type WorkspaceViewProps } from "./views.ts";
import { Workspace, type WorkspaceKind } from "./workspace.ts";

/**
 * What a kind's view and its Settings part get: where the thing is seen from, the thing, its live reference, and the
 * view's piece of the address (target §21; a view without a `route` of its own, and the Settings part, get one with no
 * segments).
 */
export type ThingViewProps<K extends AnyKind = AnyKind, R = undefined> = {
	readonly workspace: WorkspaceId;
	readonly thing: IdOf<K>;
	readonly ref: Reference<K["contract"]>;
	readonly route: ViewRoute<R>;
};

/**
 * What a kind's Settings part gets: a view's props, and whether to show the values only (`readOnly`: the screen showing
 * it writes elsewhere, as a level's settings screen does for a thing from above, target §20 rule 2).
 */
export type ThingSettingsProps<K extends AnyKind = AnyKind> = ThingViewProps<K> & { readonly readOnly: boolean };

/**
 * One way to look at things of a kind: its id, its title under "Open with", where it sits, its component, and the
 * shape of its piece of the address (none: no segments).
 */
export type ThingView<K extends AnyKind = AnyKind, R = undefined, Id extends ViewId = ViewId> = {
	readonly view: Id;
	readonly title: MessageData;
	/** `main`: beside the navigation; `page`: the whole page (it may draw its own navigation). */
	readonly area: "main" | "page";
	readonly View: ComponentType<ThingViewProps<K, R>>;
	readonly route?: RouteShape<R>;
	/**
	 * The kind's followed members the view reads (`listOf`, `whileFollowed`), or `"all"`: held with them, so the view's
	 * first render has them; none, it follows nothing by its hold (its own watches follow after the first answer).
	 */
	readonly follow?: Follow<K["contract"]>;
};

/**
 * A kind's views, each typed by its own piece `Rs[I]` (so a view's component and its shape agree) and by the id its
 * kind declares at that place: one per declared id, in order; any ids for a kind typed loosely.
 */
type ThingViews<K extends AnyKind, Rs extends readonly unknown[]> = {
	readonly [I in keyof Rs]: ThingView<K, Rs[I], IdAt<ViewIdsOf<K>, I>>;
} & { readonly length: ViewIdsOf<K>["length"] };

/** The id `W` declares at place `I`. */
type IdAt<W extends readonly ViewId[], I> = I extends keyof W ? W[I] & ViewId : never;

/**
 * What `thingPage` takes: the kind's title and icon, its views (exactly the ids the kind declares, in its order: the
 * first is the default), its Settings part and make step.
 */
export type ThingPageParts<K extends AnyKind, Rs extends readonly unknown[] = readonly unknown[]> = {
	readonly title: MessageData;
	readonly Icon: ComponentType;
	readonly views: ThingViews<K, Rs>;
	readonly Settings?: ComponentType<ThingSettingsProps<K>>;
	/** A one-line status under the thing's name on its Settings face ("Signed in", "Last backup 5 min ago"). */
	readonly Status?: ComponentType<ThingSettingsProps<K>>;
	readonly Make?: ComponentType<MakeProps<InputOf<K>>>;
	/**
	 * An `override` kind's words for what hiding one from above means at a place: none of the kind from above applies
	 * there and below (target §8, Hide), shown as the note of a from-above row's sheet ("Hidden here: agents here and
	 * below get no coding tools."); the things layer's generic line when left out.
	 */
	readonly hiddenLine?: MessageData;
	/** What its Settings face shows around its parts (see `ThingFace`); left out, its interface's, else derived. */
	readonly face?: ThingFace;
};

/** A row of a Settings face's Manage a host may offer (`Settings`' `manage`), Opens with among them. */
export type SettingsManage = "opensWith" | "inheritThings" | "move" | "archive" | "delete";

/** A thing's Manage rows its kind may offer besides Opens with (which shows wherever there are two views or more). */
export type ThingManage = Extract<SettingsManage, "move" | "delete">;

/**
 * What a thing's Settings face shows around its kind's own parts (target §5): Share (its parties and invites) and the
 * Manage rows that make sense for the kind. Left out, each is derived: Share where the kind has a view of its own (a
 * content kind: a notebook, a guestbook; a configuration kind, with none, is shared through its place), Manage Delete
 * alone for an `override` kind (one is made where it applies: moving it makes no sense), else Move and Delete.
 */
export type ThingFace = { readonly share?: boolean; readonly manage?: readonly ThingManage[] };

/** A thing kind's face with each part decided (`thingFaceOf`). */
export type ThingFaceShown = { readonly share: boolean; readonly manage: readonly ThingManage[] };

/** What a workspace's Settings face shows (target §8): Share, and its Manage rows; left out, every one. */
export type WorkspaceFace = { readonly share?: boolean; readonly manage?: readonly SettingsManage[] };

/** A workspace kind's face with each part decided (`workspaceFaceOf`). */
export type WorkspaceFaceShown = { readonly share: boolean; readonly manage: readonly SettingsManage[] };

/**
 * The face of a thing kind registered as `page` (none: a kind no plugin registers on the page) implementing an
 * interface with `heading` (its owner's, `headingOf`): the kind's own `face`, then the interface's, each part on its
 * own, else derived (see `ThingFace`).
 */
export function thingFaceOf(page: ThingPage | undefined, heading: InterfaceHeading | undefined): ThingFaceShown {
	return {
		share: page?.face?.share ?? heading?.face?.share ?? (page?.info.views.length ?? 0) > 0,
		manage:
			page?.face?.manage ?? heading?.face?.manage ?? (page?.info.override === true ? DELETE_ONLY : MOVE_AND_DELETE),
	};
}

const DELETE_ONLY: readonly ThingManage[] = ["delete"];

const MOVE_AND_DELETE: readonly ThingManage[] = ["move", "delete"];

/** The face of a workspace kind registered as `page`: its own `face`, each part left out every one. */
export function workspaceFaceOf(page: WorkspacePage | undefined): WorkspaceFaceShown {
	return { share: page?.face?.share ?? true, manage: page?.face?.manage ?? EVERY_MANAGE };
}

/** Every Manage row: what a host offers when it names none. */
export const EVERY_MANAGE: readonly SettingsManage[] = ["opensWith", "inheritThings", "move", "archive", "delete"];

/** Each thing kind's face on the page (`thingFaceOf`): one function while the registries and the kinds stay. */
export function useThingFaces(): (kind: KindName) => ThingFaceShown {
	const pages = useRegistry(ThingPages);
	const headingOfKind = useKindHeading();
	return useCallback(
		(kind: KindName) => thingFaceOf(pages?.get(kind)?.value, headingOfKind(kind)),
		[pages, headingOfKind],
	);
}

/** A kind's view ids as its declaration typed them (any ids for a kind typed loosely, as `AnyKind`). */
export type ViewIdsOf<K> = K extends { readonly "~views"?: infer W extends readonly ViewId[] } ? W : readonly ViewId[];

/** Where a thing shows on the page, without its reference: what the page's views host renders. */
export type ThingTarget = { readonly workspace: WorkspaceId; readonly thing: ThingId };

/** What an embedding hands a thing's Settings part: where the thing shows, and whether to show its values only. */
export type SettingsPartTarget = ThingTarget & { readonly readOnly: boolean };

/** What a host hands a thing's view: where the thing shows, and the view's route (its value of its own shape). */
export type HostedThingProps = ThingTarget & { readonly route: ViewRoute<unknown> };

/**
 * A kind's page entry as `pi.things.pages` holds it: the kind's data with its version chain (what a
 * holder through an interface selects a binding from), its contract and, where it gives a look, its title, icon, views
 * and Settings (holding the thing themselves) with what each view's hold follows (`follows`, by view id), and its make
 * step.
 */
export type ThingPage = {
	readonly kind: KindName;
	readonly info: KindInfo;
	readonly contract: Contract;
	/** Each view's declared follow set, by view id (a view declaring none has no entry). */
	readonly follows: ReadonlyMap<string, Follow<Contract>>;
	readonly title?: MessageData;
	readonly Icon?: ComponentType;
	readonly views: readonly HostedEntry<HostedThingProps>[];
	readonly Settings?: ComponentType<SettingsPartTarget>;
	readonly Status?: ComponentType<SettingsPartTarget>;
	readonly Make?: ComponentType<MakeProps<unknown>>;
	readonly hiddenLine?: MessageData;
	readonly face?: ThingFace;
};

/** Every kind's page entry, by kind name (the first by plugin name wins a kind; a second is reported). */
export const ThingPages = thingsPlugin.registry<readonly ThingPage[], ReadonlyMap<string, TableItem<ThingPage>>>(
	"pages",
	{ version: 1 },
);

/** A plugin's title and icon, by its name as it declares it: the add dialog's heading for its kinds. */
export type PluginTitle = { readonly plugin: PluginName; readonly title: MessageData; readonly Icon: ComponentType };

/** The plugins' titles by plugin name (`pluginTitle`); of two for one name, the later contribution's. */
export const PluginTitles = thingsPlugin.registry<PluginTitle, ReadonlyMap<PluginName, PluginTitle>>("plugin-titles", {
	version: 1,
});

/**
 * Registers `Kind` on the page and, with `parts`, tells it how to name, show and make things of the kind (target §5);
 * its views get the held reference. Without `parts` the kind is registered only (a kind with no UI of its own).
 */
export function thingPage<K extends AnyKind, const Rs extends readonly unknown[]>(
	self: FacetSelf,
	Kind: K,
	parts?: ThingPageParts<K, Rs>,
): void {
	if (parts === undefined) {
		collect(self, ThingPages, [
			{ kind: Kind.name, info: Kind.info, contract: Kind.contract, follows: NO_FOLLOWS, views: [] },
		]);
		return;
	}
	const { title, Icon, Settings, Status, Make, hiddenLine, face } = parts;
	// The tuple type is the declaration's ids, one view each.
	const views = parts.views as readonly ThingView<K>[];
	checkViews(Kind.name, "thingPage", Kind.info.views, views);
	const follows = new Map<string, Follow<Contract>>();
	for (const view of views) if (view.follow !== undefined) follows.set(view.view, view.follow);
	const entry: ThingPage = {
		kind: Kind.name,
		info: Kind.info,
		contract: Kind.contract,
		follows,
		title,
		Icon,
		views: (views as readonly ThingView<K, unknown>[]).map((view) =>
			hostedEntry({ ...view, View: holding(Kind, view.View, view.follow) }),
		),
		...(Settings === undefined ? {} : { Settings: holdingSettings(Kind, Settings) }),
		...(Status === undefined ? {} : { Status: holdingSettings(Kind, Status) }),
		// The page hands a kind's make step only input of the kind's own schema.
		...(Make === undefined ? {} : { Make: Make as ComponentType<MakeProps<unknown>> }),
		...(hiddenLine === undefined ? {} : { hiddenLine }),
		...(face === undefined ? {} : { face }),
	};
	collect(self, ThingPages, [entry]);
}

/** No view declaring a follow set. */
const NO_FOLLOWS: ReadonlyMap<string, Follow<Contract>> = new Map();

/**
 * Declaration policy the types check too (a JavaScript caller, a cast): a kind's page (`call`: `thingPage` or
 * `workspacePage`) registers exactly the views the kind declares, in that order, so a part typed by the declaration
 * finds each.
 */
function checkViews(
	kind: KindName,
	call: "thingPage" | "workspacePage",
	declared: readonly string[],
	views: readonly { readonly view: string }[],
): void {
	if (views.length === declared.length && views.every(({ view }, i) => view === declared[i])) return;
	const ids = (list: readonly string[]) => `[${list.join(", ")}]`;
	throw new Error(
		`${kind}: ${call}'s views ${ids(views.map(({ view }) => view))} are not the kind's declared views ${ids(declared)}`,
	);
}

/**
 * Gives the add dialog the heading of plugin `title.plugin`'s kinds (`<plugin>Plugin.name`): its title and icon, also
 * the source line of the rows that plugin writes (once per facet).
 */
export function pluginTitle(self: FacetSelf, title: PluginTitle): void {
	self.contribute(PluginTitles, title);
}

/** One thing held by id: loading, denied (no access there, or gone), or ready with its live reference. */
export type ThingHold<C extends Contract> =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	| { readonly kind: "ready"; readonly ref: Reference<C> };

/**
 * Thing `thing` of kind `Kind`, seen from `workspace`: the page's one reference (`useHeld`) while it is mounted,
 * following the followed members `follow` names from its hold (its first answer carries them).
 */
export function useThing<K extends AnyKind>(
	Kind: K,
	workspace: WorkspaceId,
	thing: IdOf<K>,
	options: FollowOptions<K["contract"]> = {},
): ThingHold<K["contract"]> {
	return thingHoldOf(useThingHold<K["contract"]>(Kind.contract, paramsOf<K>(workspace, thing), options));
}

/**
 * Workspace `workspace` (`PI_WORKSPACE`: Pi, resolved on the server, so a reader's tree starts without naming its id):
 * the page's one reference (`useHeld`) while it is mounted (anyone present there is let in; inert on a path to where
 * they are present), following what `follow` names (`children`) from its hold.
 */
export function useWorkspace(
	workspace: WorkspaceId,
	options: FollowOptions<typeof Workspace> = {},
): ThingHold<typeof Workspace> {
	return thingHoldOf(useThingHold(Workspace, { workspace }, options));
}

/**
 * Workspace `workspace` as `useWorkspace` holds it, or nothing (loading for good) without an id: for a place that may
 * not exist (a row's place above, a parent).
 */
export function useWorkspaceIf(workspace: WorkspaceId | null | undefined): ThingHold<typeof Workspace> {
	return thingHoldOf(
		useThingHold(Workspace, workspace === null || workspace === undefined ? undefined : { workspace }),
	);
}

/**
 * One hold as the things layer's hooks read it: loading; denied (no access there, or gone), with why; refused (the
 * host refused the hold itself: params its schema refuses, a contract it doesn't know; reported once, never a throw);
 * or ready with its live reference and the reference's state now (live, or loading again after it was: a hook that
 * sends the object something it keeps, as a searched list its query, sends it again at each live state).
 */
export type HoldAnswer<C extends Contract> =
	| { readonly kind: "loading" }
	| { readonly kind: "denied"; readonly error: unknown }
	| { readonly kind: "refused"; readonly error: unknown }
	| { readonly kind: "ready"; readonly ref: Reference<C>; readonly state: RefState };

/** `held` as a hook that shows no error answers it: a refusal is a denial there (it was reported). */
export function thingHoldOf<C extends Contract>(held: HoldAnswer<C>): ThingHold<C> {
	return held.kind === "denied" || held.kind === "refused" ? DENIED : held;
}

const LOADING = { kind: "loading" } as const;

const DENIED = { kind: "denied" } as const;

/**
 * `Type` with `params` held (the page's one reference), following what `follow` names from its hold, and where it
 * stands (see `HoldAnswer`). No `params`: nothing held, loading (a hold that waits for what decides it).
 */
export function useThingHold<C extends Contract>(
	Type: C,
	params: ParamsOf<C> | undefined,
	options: FollowOptions<C> = {},
): HoldAnswer<C> {
	const outcome = useHeldOutcome(Type, params, options);
	const ref = outcome.kind === "held" ? outcome.ref : undefined;
	const state = useRefState(ref);
	// Live, and while it loads again after it was live (a rebind, a link drop): the view stays up. The page holds remote
	// objects, whose references have `granted`; for a generic `C` TypeScript can't resolve `Reference<C>` to see it
	// (a concrete contract's reference needs no cast).
	const live = useLive(ref as LiveRef | undefined);
	// The refusal is the outcome's own object: one per refusal.
	if (outcome.kind === "refused") return outcome;
	if (ref === undefined || state === undefined) return LOADING;
	// The reference is one object across grant changes, its grant a new set per change: the answer is new with it, so
	// a reader's memo keyed on the answer derives its ticks again.
	return holdAnswerOf(ref, state, live?.granted) as HoldAnswer<C>;
}

/**
 * Where held `ref` stands, `granted` its grant while it is live (see `HoldAnswer`): one answer per reference, state
 * and grant, shared by every reader.
 */
const holdAnswerOf = answerCache(
	(held: object, state: RefState, granted: ReadonlySet<string> | undefined): HoldAnswer<Contract> => {
		// The caller's reference, of its own `C` (`useThingHold` answers it as `HoldAnswer<C>`).
		const ref = held as Reference<Contract>;
		if (granted !== undefined) return { kind: "ready", ref, state };
		switch (state.kind) {
			case "loading":
				return LOADING;
			case "failed":
				// A transient failure retries and one waiting is woken: both still load. A denial or a broken object
				// does not.
				if (state.cause.kind === "transient" || state.cause.kind === "waiting") return LOADING;
				return { kind: "denied", error: state.cause.error };
			case "ended":
				return { kind: "denied", error: state.error };
			case "live":
				return { kind: "ready", ref, state };
		}
	},
);

/**
 * `View` of kind `Kind`, holding the thing it shows with the followed members it names (`follow`): nothing while it
 * loads, the denial's text when denied, else the view with its reference and the route its host gave.
 */
function holding<K extends AnyKind, R>(
	Kind: K,
	View: ComponentType<ThingViewProps<K, R>>,
	follow?: Follow<K["contract"]>,
): ComponentType<HostedThingProps & { readonly route: ViewRoute<R> }> {
	return function HeldThingView({ workspace, thing, route }: HostedThingProps & { readonly route: ViewRoute<R> }) {
		// The view host draws a kind's view only for a thing of that kind.
		const own = thing as IdOf<K>;
		return useHeldDraw(Kind, workspace, own, follow, (ref) =>
			createElement(View, { workspace, thing: own, ref, route }),
		);
	};
}

/**
 * A kind's Settings part, holding the thing: it has no piece of its own, so it gets the route of no segments; and
 * whether its embedding shows its values only.
 */
function holdingSettings<K extends AnyKind>(
	Kind: K,
	Settings: ComponentType<ThingSettingsProps<K>>,
): ComponentType<SettingsPartTarget> {
	return function HeldSettings({ workspace, thing, readOnly }: SettingsPartTarget) {
		// A kind's Settings part is drawn only for a thing of that kind.
		const own = thing as IdOf<K>;
		return useHeldDraw(Kind, workspace, own, undefined, (ref) =>
			createElement(Settings, { workspace, thing: own, ref, route: NO_ROUTE, readOnly }),
		);
	};
}

/**
 * Thing `thing` of `Kind` held as the person with the followed members `follow` names: nothing while it loads, the
 * denial's text when denied, else `draw`.
 */
function useHeldDraw<K extends AnyKind>(
	Kind: K,
	workspace: WorkspaceId,
	thing: IdOf<K>,
	follow: Follow<K["contract"]> | undefined,
	draw: (ref: Reference<K["contract"]>) => ReactNode,
): ReactNode {
	const held = useThingHold<K["contract"]>(Kind.contract, paramsOf<K>(workspace, thing), { follow });
	const errorText = useErrorText();
	switch (held.kind) {
		case "loading":
			return null;
		case "denied":
		case "refused":
			return createElement("p", { role: "status" }, errorText(held.error));
		case "ready":
			return draw(held.ref);
	}
}

/** The route of a part with no piece of its own: no value, nothing follows, nothing to change. */
export const NO_ROUTE: ViewRoute<undefined> = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The params of a thing's object of kind `K`. */
function paramsOf<K extends AnyKind>(workspace: WorkspaceId, thing: ThingId): ParamsOf<K["contract"]> {
	// Every kind's contract has the things layer's params (`THING_PARAMS`, `defineThing`); `ThingKind` keeps it
	// generic.
	return { workspace, thing } as ParamsOf<K["contract"]>;
}

/**
 * One of a workspace kind's own views, of id `Id`: as an all-workspace view registers (`ViewOf`); or an all-workspace
 * view named by id as this kind's own (`{ view: "<plugin>.<view>" }`).
 */
export type WorkspaceKindView<R = undefined, Id extends ViewId = ViewId> =
	| (ViewOf<WorkspaceViewProps<R>, R> & { readonly view: Id })
	| { readonly view: Id; readonly View?: undefined };

/**
 * A workspace kind's own views, each typed by its own piece `Rs[I]` and by the id the kind declares at that place: one
 * per declared id, in order; any ids for a kind typed loosely.
 */
type WorkspaceKindViews<W extends WorkspaceKind, Rs extends readonly unknown[]> = {
	readonly [I in keyof Rs]: WorkspaceKindView<Rs[I], IdAt<ViewIdsOf<W>, I>>;
} & { readonly length: ViewIdsOf<W>["length"] };

/**
 * What `workspacePage` takes: the workspace kind's title and icon, its make step (typed by its input) and its own
 * views (exactly the ids the kind declares, in its order: the first is its default). A kind declaring no views may
 * leave `views` out.
 */
export type WorkspacePageParts<W extends WorkspaceKind, Rs extends readonly unknown[] = readonly unknown[]> = {
	readonly title: MessageData;
	readonly Icon: ComponentType;
	readonly Make?: ComponentType<MakeProps<InputOf<W>>>;
	/**
	 * The line a fixed thing's Settings shows under its name, saying why it can't be removed, moved or linked elsewhere
	 * ("Part of this session: ..."; target §8, "Things a workspace is made with"); the things layer's generic line when
	 * left out.
	 */
	readonly fixedLine?: MessageData;
	/** What its Settings face shows (see `WorkspaceFace`); left out, everything. */
	readonly face?: WorkspaceFace;
} & (ViewIdsOf<W>["length"] extends 0
	? { readonly views?: WorkspaceKindViews<W, Rs> }
	: { readonly views: WorkspaceKindViews<W, Rs> });

/** A workspace kind's own view as its page entry keeps it: its own, or an all-workspace view named by id. */
export type OwnView =
	| { readonly kind: "own"; readonly entry: WorkspaceEntry }
	| { readonly kind: "named"; readonly view: ViewId };

/** A workspace kind's page entry as `pi.things.workspace-pages` holds it. */
export type WorkspacePage = {
	readonly kind: KindName;
	readonly title: MessageData;
	readonly Icon: ComponentType;
	readonly Make?: ComponentType<MakeProps<unknown>>;
	readonly fixedLine?: MessageData;
	readonly face?: WorkspaceFace;
	readonly views: readonly OwnView[];
};

/** Every workspace kind's page entry, by kind name (the first by plugin name wins a kind; a second is reported). */
export const WorkspacePages = thingsPlugin.registry<
	readonly WorkspacePage[],
	ReadonlyMap<string, TableItem<WorkspacePage>>
>("workspace-pages", { version: 1 });

/**
 * Tells the page how to name, make and show workspaces of workspace kind `Kind` (target §8), how its fixed things'
 * Settings word why they stay (`fixedLine`) and what its Settings face shows (`face`).
 */
export function workspacePage<W extends WorkspaceKind, const Rs extends readonly unknown[]>(
	self: FacetSelf,
	Kind: W,
	parts: WorkspacePageParts<W, Rs>,
): void {
	const { title, Icon, Make, fixedLine, face } = parts;
	const given = (parts.views ?? []) as readonly WorkspaceKindView<unknown>[];
	checkViews(Kind.name, "workspacePage", Kind.info.views ?? [], given);
	const views = given.map(ownView);
	// The page hands a workspace kind's make step only input of the kind's own schema.
	const entry: WorkspacePage = {
		kind: Kind.name,
		title,
		Icon,
		...(Make === undefined ? {} : { Make: Make as ComponentType<MakeProps<unknown>> }),
		...(fixedLine === undefined ? {} : { fixedLine }),
		...(face === undefined ? {} : { face }),
		views,
	};
	collect(self, WorkspacePages, [entry]);
}

/** A workspace kind's view as its page entry keeps it. */
function ownView(view: WorkspaceKindView<unknown>): OwnView {
	if (view.View === undefined) return { kind: "named", view: view.view };
	return { kind: "own", entry: { ...hostedEntry(view), kinds: undefined } };
}

/**
 * An interface group's heading in the add dialog: its title and icon (the owner's alone counts, `interfaceHeading`),
 * and the Settings face of the kinds implementing it where a kind declares none of its own (`face`).
 */
export type InterfaceHeading = {
	readonly interface: InterfaceIdentity;
	readonly title: MessageData;
	readonly Icon: ComponentType;
	readonly face?: ThingFace;
};

/** The interfaces' headings by interface name: each plugin's, by plugin name (`headingOf` picks the owner's). */
export const InterfaceHeadings = thingsPlugin.registry<
	readonly InterfaceHeading[],
	ReadonlyMap<string, readonly TableItem<InterfaceHeading>[]>
>("interface-headings", { version: 1 });

/**
 * Gives the add dialog the heading of `Interface`'s group, and the kinds implementing it their Settings face where
 * they declare none (`face`): counted only from the plugin that owns the interface (the one `thingInterface`
 * registered on the server), any other plugin's left out (`headingOf`).
 */
export function interfaceHeading(
	self: FacetSelf,
	Interface: ThingInterface,
	{ title, Icon, face }: { readonly title: MessageData; readonly Icon: ComponentType; readonly face?: ThingFace },
): void {
	collect(self, InterfaceHeadings, [
		{ interface: Interface.identity, title, Icon, ...(face === undefined ? {} : { face }) },
	]);
}

/**
 * The heading of interface `name`'s group: the entry of `owner`, the plugin that owns it (`ThingKindsView`'s
 * interfaces); none while it gives none or the owner isn't known.
 */
export function headingOf(
	headings: ReadonlyMap<string, readonly TableItem<InterfaceHeading>[]>,
	name: string,
	owner: string | undefined,
): InterfaceHeading | undefined {
	return headings.get(name)?.find(({ plugin }) => plugin === owner)?.value;
}

/**
 * The heading of the interface each kind implements (`headingOf`, its owner's), none for a kind implementing none or
 * one whose owner gives none: one function while the registry and the kinds' data stay.
 */
export function useKindHeading(): (kind: KindName) => InterfaceHeading | undefined {
	const headings = useRegistry(InterfaceHeadings);
	const view = useHeld(ThingKindsView, {});
	const kinds = useWatch(view?.kinds);
	const interfaces = useWatch(view?.interfaces);
	return useCallback(
		(kind: KindName) => {
			const implemented = kinds?.[kind]?.implements ?? "";
			return implemented === "" || headings === undefined
				? undefined
				: headingOf(headings, implemented, interfaces?.[implemented]?.plugin);
		},
		[headings, kinds, interfaces],
	);
}

/**
 * What an interface-wide view gets: where the thing is seen from, the thing, its reference as the interface, and the
 * view's piece of the address (target §7, §21).
 */
export type InterfaceViewProps<I extends ThingInterface = ThingInterface, R = undefined> = {
	readonly workspace: WorkspaceId;
	readonly thing: IdOf<I>;
	readonly ref: InterfaceRef<I>;
	readonly route: ViewRoute<R>;
};

/**
 * One interface-wide way to look at a thing: as `ThingView`, its component getting the thing as the interface, and
 * the shape of its piece (none: no segments).
 */
export type InterfaceView<I extends ThingInterface = ThingInterface, R = undefined> = {
	readonly view: ViewId;
	readonly title: MessageData;
	readonly area: "main" | "page";
	readonly View: ComponentType<InterfaceViewProps<I, R>>;
	readonly route?: RouteShape<R>;
};

/** An interface's views, each typed by its own piece `Rs[I]`. */
type InterfaceViewList<I extends ThingInterface, Rs extends readonly unknown[]> = {
	readonly [N in keyof Rs]: InterfaceView<I, Rs[N]>;
};

/**
 * A plugin's interface-wide views as `pi.things.interface-views` holds them: the interface version they
 * were built for, each view holding the thing as that interface (`useThingAs`) for its component.
 */
export type InterfaceViewSet = {
	readonly interface: InterfaceIdentity;
	readonly views: readonly HostedEntry<HostedThingProps>[];
};

/** The interface-wide views by interface name: each plugin's, by plugin name, all offered. */
export const InterfaceViews = thingsPlugin.registry<
	readonly InterfaceViewSet[],
	ReadonlyMap<string, readonly TableItem<InterfaceViewSet>[]>
>("interface-views", { version: 1 });

/**
 * Offers `views` for every thing implementing `Interface`, beside its kind's own views: from any plugin, one entry per
 * plugin and interface. Each view holds the thing as the interface (`useThingAs`) and draws loading, unavailable and
 * denied itself, as a kind's view does.
 */
export function interfaceViews<I extends ThingInterface, const Rs extends readonly unknown[]>(
	self: FacetSelf,
	Interface: I,
	views: InterfaceViewList<I, Rs>,
): void {
	const held = (views as readonly InterfaceView<I, unknown>[]).map((view) =>
		hostedEntry({ ...view, View: holdingAs(Interface, view.View) }),
	);
	collect(self, InterfaceViews, [{ interface: Interface.identity, views: held }]);
}

/**
 * `View` of interface `Interface`, holding the thing it shows as that interface: nothing while it loads, the refusal's
 * or denial's text otherwise, else the view with its reference and the route its host gave.
 */
function holdingAs<I extends ThingInterface, R>(
	Interface: I,
	View: ComponentType<InterfaceViewProps<I, R>>,
): ComponentType<HostedThingProps & { readonly route: ViewRoute<R> }> {
	return function HeldInterfaceView({ workspace, thing, route }: HostedThingProps & { readonly route: ViewRoute<R> }) {
		// The view host draws an interface's view only for a thing whose kind implements it.
		const own = thing as IdOf<I>;
		const hold = useThingAs(Interface, workspace, own);
		const errorText = useErrorText();
		switch (hold.kind) {
			case "loading":
				return null;
			case "denied":
				return createElement("p", { role: "status" }, errorText(undefined));
			case "unavailable":
				return createElement("p", { role: "status" }, errorText(hold.error));
			case "ready":
				return createElement(View, { workspace, thing: own, ref: hold.ref, route });
		}
	};
}
