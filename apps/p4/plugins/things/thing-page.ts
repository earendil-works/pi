// A kind's page side (target §5): `thingPage` tells the page how to name, show and make things of a kind,
// `workspacePage` workspaces of a workspace kind (target §8), `pluginTitle` how to head a plugin's kinds in the add
// dialog, and `useThing`/`useWorkspace` hold one thing or workspace by id. A kind's views and its Settings part get the
// live reference as the person (`ThingViewProps`): `thingPage` holds it and draws loading and denied itself, so a view
// always has a held reference. Every call of a facet's setup goes into the facet's one contribution to `things.pages`
// (the collector, target §19); the first by plugin name wins a kind, a second is reported. Tokens, data and hooks: the
// base bundle carries this file through `/v1/web`.

import {
	type Contract,
	defineRegistry,
	type FacetSelf,
	type MessageData,
	type ParamsOf,
	type Reference,
	type TableItem,
} from "@earendil-works/p4/v1";
import { type LiveRef, useHeld, useLive, useRefState } from "@earendil-works/p4/v1/web";
import { type ComponentType, createElement } from "react";
import { collect } from "./collect.ts";
import type { MakeProps } from "./hooks.ts";
import type { InterfaceIdentity, ThingInterface } from "./interface.ts";
import type { InterfaceRef } from "./interface-ref.ts";
import type { AnyKind, KindInfo } from "./kind.ts";
import { useErrorText } from "./texts.ts";
import { Workspace, type WorkspaceKind } from "./workspace.ts";

/** What a kind's view and its Settings part get: where the thing is seen from, the thing, and its live reference. */
export type ThingViewProps<K extends AnyKind = AnyKind> = {
	readonly workspace: string;
	readonly thing: string;
	readonly ref: Reference<K["contract"]>;
};

/** One way to look at things of a kind: its id, its title under "Open with", where it sits, and its component. */
export type ThingView<K extends AnyKind = AnyKind, Id extends string = string> = {
	readonly view: Id;
	readonly title: MessageData;
	/** `main`: beside the navigation; `page`: the whole page (it may draw its own navigation). */
	readonly area: "main" | "page";
	readonly View: ComponentType<ThingViewProps<K>>;
};

/**
 * What `thingPage` takes: the kind's title and icon, its views (exactly the ids the kind declares, in its order: the
 * first is the default), its Settings part and make step.
 */
export type ThingPageParts<K extends AnyKind> = {
	readonly title: MessageData;
	readonly Icon: ComponentType;
	readonly views: ViewsOf<K>;
	readonly Settings?: ComponentType<ThingViewProps<K>>;
	readonly Make?: ComponentType<MakeProps<InputOf<K>>>;
};

/** A kind's view ids as its declaration typed them (any ids for a kind typed loosely, as `AnyKind`). */
export type ViewIdsOf<K> = K extends { readonly "~views"?: infer W extends readonly string[] } ? W : readonly string[];

/**
 * The views `thingPage` takes for kind `K`: one per declared id, in order (a tuple typed by the ids); any list for a
 * kind typed loosely.
 */
type ViewsOf<K extends AnyKind> = number extends ViewIdsOf<K>["length"]
	? readonly ThingView<K>[]
	: ViewTuple<K, ViewIdsOf<K>>;

/** One view per id of `W`, in its order (a mapped tuple). */
type ViewTuple<K extends AnyKind, W extends readonly string[]> = {
	readonly [I in keyof W]: ThingView<K, W[I] & string>;
};

/** The make input's type of kind `K`. */
type InputOf<K> = K extends { readonly "~input"?: infer I } ? I : never;

/** Where a thing shows on the page, without its reference: what the page's views host renders. */
export type ThingTarget = { readonly workspace: string; readonly thing: string };

/**
 * A kind's page entry as `things.pages` holds it: the kind's data with its version chain (what a holder through an
 * interface selects a binding from) and, where it gives a look, its title, icon, views and Settings (holding the thing
 * themselves) and make step.
 */
export type ThingPage = {
	readonly kind: string;
	readonly info: KindInfo;
	readonly title?: MessageData;
	readonly Icon?: ComponentType;
	readonly views: readonly {
		readonly view: string;
		readonly title: MessageData;
		readonly area: "main" | "page";
		readonly View: ComponentType<ThingTarget>;
	}[];
	readonly Settings?: ComponentType<ThingTarget>;
	readonly Make?: ComponentType<MakeProps<unknown>>;
};

/** Every kind's page entry, by kind name (the first by plugin name wins a kind; a second is reported). */
export const ThingPages = defineRegistry<readonly ThingPage[], ReadonlyMap<string, TableItem<ThingPage>>>(
	"things.pages",
	{ version: 1 },
);

/** A plugin's title and icon: the add dialog's heading for its kinds. */
export type PluginTitle = { readonly title: MessageData; readonly Icon: ComponentType };

/** The plugins' titles by plugin name; a plugin contributes its own once (`pluginTitle`). */
export const PluginTitles = defineRegistry<PluginTitle, ReadonlyMap<string, TableItem<PluginTitle>>>(
	"things.plugin-titles",
	{ version: 1 },
);

/**
 * Registers `Kind` on the page and, with `parts`, tells it how to name, show and make things of the kind (target §5);
 * its views get the held reference. Without `parts` the kind is registered only (a kind with no UI of its own).
 */
export function thingPage<K extends AnyKind>(self: FacetSelf, Kind: K, parts?: ThingPageParts<K>): void {
	if (parts === undefined) {
		collect(self, ThingPages, [{ kind: Kind.name, info: Kind.info, views: [] }]);
		return;
	}
	const { title, Icon, Settings, Make } = parts;
	// The tuple type is the declaration's ids, one view each.
	const views = parts.views as readonly ThingView<K>[];
	checkViews(Kind, views);
	const entry: ThingPage = {
		kind: Kind.name,
		info: Kind.info,
		title,
		Icon,
		views: views.map(({ view, title: viewTitle, area, View }) => ({
			view,
			title: viewTitle,
			area,
			View: holding(Kind, View),
		})),
		...(Settings === undefined ? {} : { Settings: holding(Kind, Settings) }),
		// The page hands a kind's make step only input of the kind's own schema.
		...(Make === undefined ? {} : { Make: Make as ComponentType<MakeProps<unknown>> }),
	};
	collect(self, ThingPages, [entry]);
}

/**
 * Declaration policy the types check too (a JavaScript caller, a cast): a kind's page registers exactly the views the
 * kind declares, in that order, so a `ThingPart` typed by the declaration finds each.
 */
function checkViews(Kind: AnyKind, views: readonly { readonly view: string }[]): void {
	const declared = Kind.info.views;
	if (views.length === declared.length && views.every(({ view }, i) => view === declared[i])) return;
	const ids = (list: readonly string[]) => `[${list.join(", ")}]`;
	throw new Error(
		`${Kind.name}: thingPage's views ${ids(views.map(({ view }) => view))} are not the kind's declared views ${ids(declared)}`,
	);
}

/** Gives the add dialog the heading of the calling plugin's kinds: its title and icon (once per facet). */
export function pluginTitle(self: FacetSelf, title: PluginTitle): void {
	self.contribute(PluginTitles, title);
}

/** One thing held by id: loading, denied (no access there, or gone), or ready with its live reference. */
export type ThingHold<C extends Contract> =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	| { readonly kind: "ready"; readonly ref: Reference<C> };

/** Thing `thing` of kind `Kind`, seen from `workspace`: the page's one reference (`useHeld`) while it is mounted. */
export function useThing<K extends AnyKind>(Kind: K, workspace: string, thing: string): ThingHold<K["contract"]> {
	return useThingHold<K["contract"]>(Kind.contract, paramsOf<K>(workspace, thing)).hold;
}

/** Workspace `workspace`: the page's one reference (`useHeld`) while it is mounted (anyone present there is let in). */
export function useWorkspace(workspace: string): ThingHold<typeof Workspace> {
	return useThingHold(Workspace, { workspace }).hold;
}

const LOADING = { hold: { kind: "loading" }, error: undefined } as const;

const DENIED = { kind: "denied" } as const;

/** `Type` with `params` held (the page's one reference), and where it stands; `error`: why it is denied. */
export function useThingHold<C extends Contract>(
	Type: C,
	params: ParamsOf<C>,
): { readonly hold: ThingHold<C>; readonly error: unknown } {
	const ref = useHeld(Type, params);
	const state = useRefState(ref);
	// Live, and while it loads again after it was live (a rebind, a link drop): the view stays up.
	// A kind's contract and `Workspace` are remote: their references have `granted`.
	const live = useLive(ref as LiveRef | undefined);
	if (ref === undefined || state === undefined) return LOADING;
	if (live !== undefined) return { hold: { kind: "ready", ref }, error: undefined };
	switch (state.kind) {
		case "loading":
			return LOADING;
		case "failed":
			// A transient failure retries and one waiting is woken: both still load. A denial or a broken object does
			// not.
			if (state.cause.kind === "transient" || state.cause.kind === "waiting") return LOADING;
			return { hold: DENIED, error: state.cause.error };
		case "ended":
			return { hold: DENIED, error: state.error };
		case "live":
			return { hold: { kind: "ready", ref }, error: undefined };
	}
}

/** `View` of kind `Kind`, holding the thing it shows: nothing while it loads, the denial's text when denied. */
function holding<K extends AnyKind>(Kind: K, View: ComponentType<ThingViewProps<K>>): ComponentType<ThingTarget> {
	return function HeldThingView({ workspace, thing }: ThingTarget) {
		const { hold, error } = useThingHold<K["contract"]>(Kind.contract, paramsOf<K>(workspace, thing));
		const errorText = useErrorText();
		switch (hold.kind) {
			case "loading":
				return null;
			case "denied":
				return createElement("p", { role: "status" }, errorText(error));
			case "ready":
				return createElement(View, { workspace, thing, ref: hold.ref });
		}
	};
}

/** The params of a thing's object of kind `K`. */
function paramsOf<K extends AnyKind>(workspace: string, thing: string): ParamsOf<K["contract"]> {
	// Every kind's contract has the things layer's params (`THING_PARAMS`, `defineThing`); `ThingKind` keeps it
	// generic.
	return { workspace, thing } as ParamsOf<K["contract"]>;
}

/** What `workspacePage` takes: the workspace kind's title and icon, and its make step (typed by its input). */
export type WorkspacePageParts<W extends WorkspaceKind> = {
	readonly title: MessageData;
	readonly Icon: ComponentType;
	readonly Make?: ComponentType<MakeProps<InputOf<W>>>;
};

/** A workspace kind's page entry as `things.workspace-pages` holds it. */
export type WorkspacePage = {
	readonly kind: string;
	readonly title: MessageData;
	readonly Icon: ComponentType;
	readonly Make?: ComponentType<MakeProps<unknown>>;
};

/** Every workspace kind's page entry, by kind name (the first by plugin name wins a kind; a second is reported). */
export const WorkspacePages = defineRegistry<readonly WorkspacePage[], ReadonlyMap<string, TableItem<WorkspacePage>>>(
	"things.workspace-pages",
	{ version: 1 },
);

/** Tells the page how to name and make workspaces of workspace kind `Kind` (target §8). */
export function workspacePage<W extends WorkspaceKind>(self: FacetSelf, Kind: W, parts: WorkspacePageParts<W>): void {
	const { title, Icon, Make } = parts;
	// The page hands a workspace kind's make step only input of the kind's own schema.
	const entry: WorkspacePage = {
		kind: Kind.name,
		title,
		Icon,
		...(Make === undefined ? {} : { Make: Make as ComponentType<MakeProps<unknown>> }),
	};
	collect(self, WorkspacePages, [entry]);
}

/**
 * An interface group's heading in the add dialog: its title and icon (the owner's alone counts, `interfaceHeading`).
 */
export type InterfaceHeading = {
	readonly interface: InterfaceIdentity;
	readonly title: MessageData;
	readonly Icon: ComponentType;
};

/** The interfaces' headings by interface name: each plugin's, by plugin name (`headingOf` picks the owner's). */
export const InterfaceHeadings = defineRegistry<
	readonly InterfaceHeading[],
	ReadonlyMap<string, readonly TableItem<InterfaceHeading>[]>
>("things.interface-headings", { version: 1 });

/**
 * Gives the add dialog the heading of `Interface`'s group: counted only from the plugin that owns the interface (the
 * one `thingInterface` registered on the server), any other plugin's left out (`headingOf`).
 */
export function interfaceHeading(
	self: FacetSelf,
	Interface: ThingInterface,
	{ title, Icon }: { readonly title: MessageData; readonly Icon: ComponentType },
): void {
	collect(self, InterfaceHeadings, [{ interface: Interface.identity, title, Icon }]);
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

/** What an interface-wide view gets: where the thing is seen from, the thing, and its reference as the interface. */
export type InterfaceViewProps<I extends ThingInterface = ThingInterface> = {
	readonly workspace: string;
	readonly thing: string;
	readonly ref: InterfaceRef<I>;
};

/** One interface-wide way to look at a thing: as `ThingView`, its component getting the thing as the interface. */
export type InterfaceView<I extends ThingInterface = ThingInterface> = {
	readonly view: string;
	readonly title: MessageData;
	readonly area: "main" | "page";
	readonly View: ComponentType<InterfaceViewProps<I>>;
};

/**
 * A plugin's interface-wide views as `things.interface-views` holds them: the interface version they were built for.
 */
export type InterfaceViewSet = {
	readonly interface: InterfaceIdentity;
	readonly views: readonly InterfaceView[];
};

/** The interface-wide views by interface name: each plugin's, by plugin name, all offered. */
export const InterfaceViews = defineRegistry<
	readonly InterfaceViewSet[],
	ReadonlyMap<string, readonly TableItem<InterfaceViewSet>[]>
>("things.interface-views", { version: 1 });

/**
 * Offers `views` for every thing implementing `Interface`, beside its kind's own views: from any plugin, one entry per
 * plugin and interface. The page holds the thing as the interface for them (`useThingAs`, ERNDL-1248).
 */
export function interfaceViews<I extends ThingInterface>(
	self: FacetSelf,
	Interface: I,
	views: readonly InterfaceView<I>[],
): void {
	// The registry keeps any interface's views; the page hands each a reference held as its interface.
	collect(self, InterfaceViews, [{ interface: Interface.identity, views: views as readonly InterfaceView[] }]);
}
