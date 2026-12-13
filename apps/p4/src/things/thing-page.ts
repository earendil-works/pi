// A kind's page side (target §5): `thingPage` tells the page how to name, show and make things of a kind,
// `workspacePage` workspaces of a workspace kind (target §8), `pluginTitle` how to head a plugin's kinds in the add
// dialog, and `useThing`/`useWorkspace` hold one thing or workspace by id. What a Settings face shows around a kind's
// own parts (Share, the Manage rows) is the kind's `face` (`ThingFace`, `WorkspaceFace`), an interface's owner's for
// the kinds implementing it (`interfaceHeading`), else derived from the kind (`thingFaceOf`, `workspaceFaceOf`). A
// kind's views and its Settings parts get the thing as the person reads it (`ThingViewProps.held`, a `Held` snapshot
// with the members the registration names in `read`): `thingPage` holds it, keys the view by its target (another
// thing is another mount) and draws loading, unavailable and failed itself, so a view renders only once its hold is
// ready. Every call of a facet's setup goes into the facet's one contribution to
// `pi.things.pages` (the collector, target §19); the first by plugin name wins a kind, a second is
// reported. Tokens, data and hooks, in the base's page code (`/v1/web`).

import type {
	Contract,
	FacetSelf,
	KindName,
	MessageData,
	ParamsOf,
	PluginName,
	TableItem,
	ThingId,
	ViewId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	ErrorLine,
	type Held,
	type Hold,
	NotAvailable,
	type Read,
	type RouteShape,
	useHeld,
	useRegistry,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, createElement, type ReactNode, useCallback } from "react";
import { useNamedHeld } from "../api/v1/web/held.ts";
import { collect } from "./collect.ts";
import type { MakeProps } from "./hooks.ts";
import type { InterfaceIdentity, ThingInterface } from "./interface.ts";
import type { AnyKind, IdOf, InputOf, KindInfo } from "./kind.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { thingsPlugin } from "./plugin.ts";
import { targetKey } from "./target-key.ts";
import { useThingAs } from "./thing-as-page.ts";
import { type HostedEntry, hostedEntry, type ViewOf, type WorkspaceEntry, type WorkspaceViewProps } from "./views.ts";
import { Workspace, type WorkspaceKind } from "./workspace.ts";

/**
 * What a kind's view and its Settings part get: where the thing is seen from, the thing, the thing as the person reads
 * it (`held`: the values of the members `R` names, what each granted tick lets them do), and the view's piece of the
 * address (`route`, of value `P`; target §21; a view without a `route` of its own, and the Settings part, get one with
 * no segments).
 */
export type ThingViewProps<K extends AnyKind = AnyKind, R extends Read<K["contract"]> = readonly [], P = undefined> = {
	readonly workspace: WorkspaceId;
	readonly thing: IdOf<K>;
	readonly held: Held<K["contract"], R>;
	readonly route: ViewRoute<P>;
};

/**
 * What a kind's Settings part (and its `Status` line) gets: a view's props, and whether to show the values only
 * (`readOnly`: the screen showing it writes elsewhere, as a level's settings screen does for a thing from above, target
 * §20 rule 2).
 */
export type ThingSettingsProps<
	K extends AnyKind = AnyKind,
	R extends Read<K["contract"]> = readonly [],
> = ThingViewProps<K, R> & { readonly readOnly: boolean };

/**
 * One way to look at things of a kind: its id, its title under "Open with", where it sits, its component, the state
 * members it reads (`read`: its hold follows them from the first answer, its `held.data` has their values) and the
 * shape of its piece of the address (none: no segments).
 */
export type ThingView<
	K extends AnyKind = AnyKind,
	P = undefined,
	Id extends ViewId = ViewId,
	R extends Read<K["contract"]> = Read<K["contract"]>,
> = {
	readonly view: Id;
	readonly title: MessageData;
	/** `main`: beside the navigation; `page`: the whole page (it may draw its own navigation). */
	readonly area: "main" | "page";
	readonly View: ComponentType<ThingViewProps<K, R, P>>;
	readonly route?: RouteShape<P>;
	/** The state members the view reads; none, `held.data` is empty. */
	readonly read?: R;
};

/** A kind's view as `thingPage` takes it before its types are checked against its component (`ThingViews`). */
export type AnyThingView = {
	readonly view: ViewId;
	readonly View: ComponentType<never>;
	// biome-ignore lint/suspicious/noExplicitAny: any piece: `ThingViews` infers each view's own.
	readonly route?: RouteShape<any>;
	readonly read?: readonly string[];
};

/**
 * A kind's views `Vs`, each checked as a `ThingView` of its own piece (its `route`'s) and read set (its `read`), so a
 * view's component, its shape and what it reads agree, and by the id its kind declares at that place: one per declared
 * id, in order; any ids for a kind typed loosely.
 */
type ThingViews<K extends AnyKind, Vs extends readonly AnyThingView[]> = {
	readonly [I in keyof Vs]: CheckedView<K, Vs[I], IdAt<ViewIdsOf<K>, I>>;
} & { readonly length: ViewIdsOf<K>["length"] };

/** View entry `V` as the `ThingView` its `route` and `read` make it, of id `Id`. */
type CheckedView<K extends AnyKind, V, Id extends ViewId> = ThingView<K, PieceOf<V>, Id, ViewRead<K, V>>;

/** The piece of a view entry: its `route`'s value, none without one. */
type PieceOf<V> = V extends { readonly route: RouteShape<infer P> } ? P : undefined;

/** The read set of a view entry of kind `K`: its `read` (members `K` doesn't have: refused), none without one. */
type ViewRead<K extends AnyKind, V> = V extends { readonly read: infer R extends readonly string[] }
	? R extends Read<K["contract"]>
		? R
		: never
	: readonly [];

/** The id `W` declares at place `I`. */
type IdAt<W extends readonly ViewId[], I> = I extends keyof W ? W[I] & ViewId : never;

/**
 * What `thingPage` takes: the kind's title and icon, its views (exactly the ids the kind declares, in its order: the
 * first is the default), its Settings part and its status line, each with the members it reads (`settingsRead`,
 * `statusRead`: members every reader of the part has; a member only some readers have a tick for is watched through
 * `held.can.<tick>?.member`), and its make step.
 */
export type ThingPageParts<
	K extends AnyKind,
	Vs extends readonly AnyThingView[] = readonly AnyThingView[],
	SR extends Read<K["contract"]> = readonly [],
	TR extends Read<K["contract"]> = readonly [],
> = {
	readonly title: MessageData;
	readonly Icon: ComponentType;
	readonly views: Vs & ThingViews<K, Vs>;
	readonly Settings?: ComponentType<ThingSettingsProps<K, NoInfer<SR>>>;
	/** The members the Settings part reads, its `held.data`. */
	readonly settingsRead?: SR;
	/** A one-line status under the thing's name on its Settings face ("Signed in", "Last backup 5 min ago"). */
	readonly Status?: ComponentType<ThingSettingsProps<K, NoInfer<TR>>>;
	/** The members the status line reads, its `held.data`. */
	readonly statusRead?: TR;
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
 * and Settings (holding the thing themselves) with what each view reads (`reads`, by view id), and its make step.
 */
export type ThingPage = {
	readonly kind: KindName;
	readonly info: KindInfo;
	readonly contract: Contract;
	/** Each view's read set, by view id (a view reading nothing has no entry). */
	readonly reads: ReadonlyMap<string, readonly string[]>;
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
 * its views get the thing held with what they read. Without `parts` the kind is registered only (a kind with no UI of
 * its own).
 */
export function thingPage<
	K extends AnyKind,
	const Vs extends readonly AnyThingView[],
	const SR extends Read<K["contract"]> = readonly [],
	const TR extends Read<K["contract"]> = readonly [],
>(self: FacetSelf, Kind: K, parts?: ThingPageParts<K, Vs, SR, TR>): void {
	if (parts === undefined) {
		collect(self, ThingPages, [
			{ kind: Kind.name, info: Kind.info, contract: Kind.contract, reads: NO_READS, views: [] },
		]);
		return;
	}
	const { title, Icon, Settings, settingsRead, Status, statusRead, Make, hiddenLine, face } = parts;
	// `ThingViews` checked each entry against its own piece and read set.
	const views = parts.views as unknown as readonly ThingView<K, unknown>[];
	checkViews(Kind.name, "thingPage", Kind.info.views, views);
	const reads = new Map<string, readonly string[]>();
	for (const view of views) if (view.read !== undefined && view.read.length > 0) reads.set(view.view, view.read);
	const entry: ThingPage = {
		kind: Kind.name,
		info: Kind.info,
		contract: Kind.contract,
		reads,
		title,
		Icon,
		views: views.map((view) =>
			hostedEntry({
				...view,
				View: holding(Kind, view.View, view.read ?? NO_READ, `${Kind.name}'s view ${view.view}`),
			}),
		),
		...(Settings === undefined
			? {}
			: { Settings: holdingSettings(Kind, Settings, settingsRead, `${Kind.name}'s Settings part`) }),
		...(Status === undefined
			? {}
			: { Status: holdingSettings(Kind, Status, statusRead, `${Kind.name}'s Status part`) }),
		// The page hands a kind's make step only input of the kind's own schema.
		...(Make === undefined ? {} : { Make: Make as ComponentType<MakeProps<unknown>> }),
		...(hiddenLine === undefined ? {} : { hiddenLine }),
		...(face === undefined ? {} : { face }),
	};
	collect(self, ThingPages, [entry]);
}

/** No view reading anything. */
const NO_READS: ReadonlyMap<string, readonly string[]> = new Map();

/** A read set naming nothing. */
const NO_READ = [] as const;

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

/**
 * Thing `thing` of kind `Kind`, seen from `workspace` (none: nothing held, loading): the page's one reference
 * (`useHeld`) while it is mounted, its hold following what `read` names (its first answer carries them).
 */
export function useThing<K extends AnyKind, const R extends Read<K["contract"]> = readonly []>(
	Kind: K,
	workspace: WorkspaceId,
	thing: IdOf<K> | undefined,
	read: R,
): Hold<K["contract"], R> {
	return useHeld<K["contract"], R>(
		Kind.contract,
		thing === undefined ? undefined : paramsOf<K>(workspace, thing),
		read,
	);
}

/**
 * Workspace `workspace` (`PI_WORKSPACE`: Pi, resolved on the server, so a reader's tree starts without naming its id;
 * none: nothing held, loading): the page's one reference (`useHeld`) while it is mounted (anyone present there is let
 * in; inert on a path to where they are present), its hold following what `read` names (`children`).
 */
export function useWorkspace<const R extends Read<typeof Workspace> = readonly []>(
	workspace: WorkspaceId | undefined,
	read: R,
): Hold<typeof Workspace, R> {
	return useHeld<typeof Workspace, R>(Workspace, workspace === undefined ? undefined : { workspace }, read);
}

/**
 * `View` of kind `Kind`, holding the thing it shows with the members it reads (`read`): keyed by the thing, so another
 * thing is another mount; nothing while it loads, "Not available" when unavailable, the failure's words when failed,
 * else the view with its snapshot and the route its host gave. A member read and never used is reported as `name`'s
 * (its registration).
 */
function holding<K extends AnyKind, P>(
	Kind: K,
	View: ComponentType<ThingViewProps<K, Read<K["contract"]>, P>>,
	read: Read<K["contract"]>,
	name: string,
): ComponentType<HostedThingProps & { readonly route: ViewRoute<P> }> {
	return function HeldThingView({ workspace, thing, route }: HostedThingProps & { readonly route: ViewRoute<P> }) {
		// The view host draws a kind's view only for a thing of that kind.
		const own = thing as IdOf<K>;
		return drawn(useNamedHeld(name, Kind.contract, paramsOf<K>(workspace, own), read), (held) =>
			createElement(View, {
				key: targetKey({ kind: "thing", workspace, thing: own }),
				workspace,
				thing: own,
				held,
				route,
			}),
		);
	};
}

/**
 * A kind's Settings part (or its status line), holding the thing with what it reads: it has no piece of its own, so it
 * gets the route of no segments; and whether its embedding shows its values only. Keyed by the thing, as a view. It
 * draws nothing while it loads and where the reader can't read the thing (a Settings face shows its own rows around it:
 * no "Not available" inside them), the failure's words when failed.
 */
function holdingSettings<K extends AnyKind, R extends Read<K["contract"]>>(
	Kind: K,
	Settings: ComponentType<ThingSettingsProps<K, R>>,
	given: R | undefined,
	name: string,
): ComponentType<SettingsPartTarget> {
	// No read set: the part's `held.data` is empty, as its type (the default `readonly []`) says.
	const read = given ?? (NO_READ as Read<K["contract"]> as R);
	return function HeldSettings({ workspace, thing, readOnly }: SettingsPartTarget) {
		// A kind's Settings part is drawn only for a thing of that kind.
		const own = thing as IdOf<K>;
		const hold = useNamedHeld(name, Kind.contract, paramsOf<K>(workspace, own), read);
		if (hold.kind === "unavailable") return null;
		return drawn(hold, (held) =>
			createElement(Settings, {
				key: targetKey({ kind: "thing", workspace, thing: own }),
				workspace,
				thing: own,
				held,
				route: NO_ROUTE,
				readOnly,
			}),
		);
	};
}

/**
 * What a host draws for `hold`: nothing while it loads, "Not available" when unavailable, the failure's words when
 * failed, else `draw` with its snapshot.
 */
export function drawn<C extends Contract, R extends Read<C>>(
	hold: Hold<C, R>,
	draw: (held: Held<C, R>) => ReactNode,
): ReactNode {
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return createElement(NotAvailable);
		case "failed":
			return createElement(ErrorLine, { text: hold.error });
		case "ready":
			return draw(hold.held);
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
	const view = useHeld(ThingKindsView, {}, KINDS_VIEW);
	const kinds = view.kind === "ready" ? view.held.data.kinds : undefined;
	const interfaces = view.kind === "ready" ? view.held.data.interfaces : undefined;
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

/** What `useKindHeading` reads of the kinds' data. */
const KINDS_VIEW = ["kinds", "interfaces"] as const;

/**
 * What an interface-wide view gets: where the thing is seen from, the thing, the thing as the person reads it through
 * the interface (`held`, with the members `R` names), and the view's piece of the address (target §7, §21).
 */
export type InterfaceViewProps<
	I extends ThingInterface = ThingInterface,
	R extends Read<I["contract"]> = readonly [],
	P = undefined,
> = {
	readonly workspace: WorkspaceId;
	readonly thing: IdOf<I>;
	readonly held: Held<I["contract"], R>;
	readonly route: ViewRoute<P>;
};

/**
 * One interface-wide way to look at a thing: as `ThingView`, its component getting the thing as the interface, what
 * it reads, and the shape of its piece (none: no segments).
 */
export type InterfaceView<
	I extends ThingInterface = ThingInterface,
	P = undefined,
	R extends Read<I["contract"]> = Read<I["contract"]>,
> = {
	readonly view: ViewId;
	readonly title: MessageData;
	readonly area: "main" | "page";
	readonly View: ComponentType<InterfaceViewProps<I, R, P>>;
	readonly route?: RouteShape<P>;
	readonly read?: R;
};

/** An interface's views `Vs`, each checked as an `InterfaceView` of its own piece and read set (`ThingViews`'). */
type InterfaceViewList<I extends ThingInterface, Vs extends readonly AnyThingView[]> = {
	readonly [N in keyof Vs]: InterfaceView<I, PieceOf<Vs[N]>, InterfaceRead<I, Vs[N]>>;
};

/** The read set of a view entry of interface `I`: its `read` (members `I` doesn't have: refused), none without one. */
type InterfaceRead<I extends ThingInterface, V> = V extends { readonly read: infer R extends readonly string[] }
	? R extends Read<I["contract"]>
		? R
		: never
	: readonly [];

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
 * plugin and interface. Each view holds the thing as the interface (`useThingAs`) with what it reads, keyed by the
 * thing, and draws loading, unavailable and failed itself, as a kind's view does.
 */
export function interfaceViews<I extends ThingInterface, const Vs extends readonly AnyThingView[]>(
	self: FacetSelf,
	Interface: I,
	views: Vs & InterfaceViewList<I, Vs>,
): void {
	// `InterfaceViewList` checked each entry against its own piece and read set.
	const held = (views as unknown as readonly InterfaceView<I, unknown>[]).map((view) =>
		hostedEntry({ ...view, View: holdingAs(Interface, view.View, view.read ?? NO_READ) }),
	);
	collect(self, InterfaceViews, [{ interface: Interface.identity, views: held }]);
}

/**
 * `View` of interface `Interface`, holding the thing it shows as that interface with what it reads, keyed by the
 * thing: nothing while it loads, "Not available" when unavailable (also a kind this page can't bind as the interface),
 * the failure's words when failed, else the view with its snapshot and the route its host gave.
 */
function holdingAs<I extends ThingInterface, P>(
	Interface: I,
	View: ComponentType<InterfaceViewProps<I, Read<I["contract"]>, P>>,
	read: Read<I["contract"]>,
): ComponentType<HostedThingProps & { readonly route: ViewRoute<P> }> {
	return function HeldInterfaceView({ workspace, thing, route }: HostedThingProps & { readonly route: ViewRoute<P> }) {
		// The view host draws an interface's view only for a thing whose kind implements it.
		const own = thing as IdOf<I>;
		return drawn(useThingAs(Interface, workspace, own, read), (held) =>
			createElement(View, {
				key: targetKey({ kind: "thing", workspace, thing: own }),
				workspace,
				thing: own,
				held,
				route,
			}),
		);
	};
}
