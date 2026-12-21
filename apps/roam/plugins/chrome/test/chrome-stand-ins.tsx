// The chrome's page tests' world on page stand-ins (the browser's `chrome-page.ts`): the test app's tree (`A`, opening
// with the test app, its children `C` and `O`, `N` below `A`, opening with the nested app, with a child `M`; a place
// `Secret` beside them) seen by Anna (in `A` only), Kim (in `C` only) or Lea (in `O` only), on a page whose root is the
// chrome's (`PageRoot`), the test app's page facet, the test plugins a case names and its own facets beside it, at an
// address; and a host keeping the page's sign-in, as the host bridge's in an app or a framing shell (`HOST_KEEPS`).

import { type Context, defineFacet, type PiRoamPrincipal, type PluginFacet } from "@earendil-works/pi-roam/v1";
import { ids, Place, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInPlace,
	type StandInThing,
} from "@earendil-works/pi-roam/v1/testing/page";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { piKeysStandIn } from "../../../test/command-menu-rows.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import framingHost from "../../../test/plugins/framing-host/web.tsx";
import testApp from "../../../test/plugins/test-app/web.tsx";
import testHome from "../../../test/plugins/test-home/web.tsx";
import testTiles from "../../../test/plugins/test-tiles/web.tsx";
import { HostKeepsSignIn } from "../contract.web.ts";

/** The tree's places. */
export const PI = ids.workspace("pi");
export const A = ids.workspace("app");
export const C = ids.workspace("child");
export const O = ids.workspace("other");
export const N = ids.workspace("nested");
export const M = ids.workspace("inner");
export const SECRET = ids.workspace("secret");

/** Who the page signs in as: each a person in one place of the tree only. */
export type Who = "anna" | "kim" | "lea";

/** An editor's Workspace ticks at a place: every one of a place's own. */
const EDITOR: StandInPlace["ticks"] = ["move", "rename", "hide", "share"];

/** The place each person is in. */
const IN: Readonly<Record<Who, typeof A>> = { anna: A, kim: C, lea: O };

/** The test plugins a case may load beside the test app, by their folders' names. */
const PLUGINS = {
	"test-tiles": testTiles,
	"test-home": testHome,
	"framing-host": framingHost,
	"chrome-kinds": chromeKinds,
} as const;

/**
 * The tree as `who` stands in it: present in their place and below it, passing through above it, none elsewhere; the
 * things `inA` in `A`.
 */
function tree(who: Who, inA: readonly StandInThing[]): StandInPlace {
	const place = (
		workspace: typeof A,
		kind: string,
		name: string,
		children: readonly StandInPlace[] = [],
		app?: string,
	): StandInPlace => ({
		workspace,
		kind: ids.kind(kind),
		name,
		...(app === undefined ? {} : { opensWith: { kind: "app", app: ids.view(app) } }),
		// An editor of their place, there and below.
		...(workspace === IN[who] ? { ticks: EDITOR } : {}),
		children,
	});
	const app = (children: readonly StandInPlace[]): StandInPlace => ({
		...place(A, "roam-test-app.app", "App", children, "roam-test-app.app"),
		things: inA,
	});
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		ticks: "inert",
		children: [
			app([
				place(C, "roam-test-app.child", "Child"),
				place(O, "roam-test-app.other", "Other"),
				place(
					N,
					"roam-test-app.nested",
					"Nested",
					[place(M, "roam-test-app.child", "Inner")],
					"roam-test-app.nested",
				),
			]),
			{ workspace: SECRET, kind: Place.name, name: "Secret", ticks: "none" },
		],
	};
}

/** The page's root, as the page draws it: the chrome's frame. */
export function Root() {
	const Frame = useRegistry(PageRoot);
	return Frame === undefined ? null : <Frame />;
}

/**
 * The chrome's page for `who` at `address`, the test app, `plugins` and the case's own `facets` beside it, at
 * `viewport`, drawn.
 */
export async function chromeStandIns(
	options: {
		readonly who?: Who;
		/** `who` is an owner of the Pi. */
		readonly owner?: true;
		readonly address: string;
		readonly plugins?: readonly (keyof typeof PLUGINS)[];
		readonly viewport?: Viewport;
		/** The things in `A`, and the stand-ins serving their kinds' objects. */
		readonly inA?: readonly StandInThing[];
		readonly serve?: readonly StandIn[];
		/** Facets of the case's own beside them (a contribution a case makes: the person's key changes). */
		readonly facets?: readonly PluginFacet<PiRoamPrincipal>[];
		/** The commands plugin loaded too (the Pi's keys served): the command menu, for a case running commands from it. */
		readonly commands?: true;
		/** Why the case crashes a view on purpose (`pageStandIns`' `expectErrors`). */
		readonly expectErrors?: string;
	},
	context: Context,
): Promise<PageStandIns> {
	const who = options.who ?? "anna";
	const facets: PluginFacet<PiRoamPrincipal>[] = [
		{ name: "test-app", facet: testApp },
		...(options.plugins ?? []).map((name) => ({ name, facet: PLUGINS[name] })),
		...(options.facets ?? []),
	];
	const page = await pageStandIns(
		{
			as: { person: ids.person(who), name: who[0]!.toUpperCase() + who.slice(1), owner: options.owner === true },
			tree: tree(who, options.inA ?? []),
			serve: [...(options.serve ?? []), ...(options.commands ? [piKeysStandIn()] : [])],
			builtIns: ["chrome", ...(options.commands ? ["commands"] : []), "things", "layout", "preferences"],
			facets,
			address: options.address,
			...(options.viewport === undefined ? {} : { viewport: options.viewport }),
			...(options.expectErrors === undefined ? {} : { expectErrors: options.expectErrors }),
		},
		context,
	);
	page.render(<Root />);
	return page;
}

/** A host keeping the page's sign-in, as the host bridge says it in an app or a framing shell: no Sign out offered. */
export const HOST_KEEPS: PluginFacet<PiRoamPrincipal> = {
	name: "x-host-keeps",
	facet: defineFacet((_host, self) => {
		self.contribute(HostKeepsSignIn, true);
	}),
};
