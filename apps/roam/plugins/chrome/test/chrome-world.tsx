// The chrome's component tests' world on the real server: the test app's tree (`A`, opening with the test app, its
// children `C` and `O`, `N` below `A`, opening with the nested app, with a child `M`; a place `Secret` beside them) seen
// by Anna, an Editor in one place of it only (`A`, unless a case says otherwise), or by the Pi's owner, on a page whose
// root is the chrome's (`PageRoot`), the test app's page facet, the test plugins a case names and its own facets beside
// it. A file on it names the test plugins with a server half: `// roam-test: plugins test/plugins/test-app` (and
// `chrome-kinds`, for a thing `inA`).

import assert from "node:assert/strict";
import {
	defineFacet,
	type KindName,
	type PiRoamPrincipal,
	type PluginFacet,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import framingHost from "../../../test/plugins/framing-host/web.tsx";
import testApp from "../../../test/plugins/test-app/web.tsx";
import testHome from "../../../test/plugins/test-home/web.tsx";
import testTiles from "../../../test/plugins/test-tiles/web.tsx";
import { present, worldPage } from "../../../test/world-page.tsx";
import { HostKeepsSignIn } from "../contract.web.ts";

const PLUGINS = {
	"test-tiles": testTiles,
	"test-home": testHome,
	"framing-host": framingHost,
	"chrome-kinds": chromeKinds,
} as const;

/** The case's places, and the thing it asked for in `A`. */
export type Tree = {
	readonly PI: WorkspaceId;
	readonly A: WorkspaceId;
	readonly C: WorkspaceId;
	readonly O: WorkspaceId;
	readonly N: WorkspaceId;
	readonly M: WorkspaceId;
	readonly card: ThingId | undefined;
};

/** The built-in plugins the chrome's page is drawn with. */
export const CHROME = ["chrome", "things", "layout", "preferences"] as const;

/** The page's root, as the page draws it: the chrome's frame. */
export function Root() {
	const Frame = useRegistry(PageRoot);
	return Frame === undefined ? null : <Frame />;
}

/** The chrome's page at an address of the case's tree, drawn. */
export async function chromePage(options: {
	readonly address: string | ((tree: Tree) => string);
	/** The place the page's person is an Editor in, `A` by default; the Pi's owner is in every one. */
	readonly in?: "A" | "C" | "O" | "owner";
	readonly plugins?: readonly (keyof typeof PLUGINS)[];
	readonly viewport?: Viewport;
	readonly inA?: { readonly kind: KindName; readonly name: string };
	/** Facets of the case's own beside them (a contribution a case makes: the person's key changes). */
	readonly facets?: readonly PluginFacet<PiRoamPrincipal>[];
	/** The commands plugin's page loaded too: the command menu, for a case running commands from it. */
	readonly commands?: true;
	/** Why the case crashes a view on purpose. */
	readonly expectErrors?: string;
}): Promise<{ readonly page: ComponentPage; readonly tree: Tree }> {
	const { address, in: place = "A", plugins = [], inA } = options;
	const { page, tree } = await worldPage(
		{
			as: place === "owner" ? "owner" : "outsider",
			builtIns: [...CHROME, ...(options.commands ? ["commands"] : [])],
			facets: [
				{ name: "test-app", facet: testApp },
				...plugins.map((name) => ({ name, facet: PLUGINS[name] })),
				...(options.facets ?? []),
			],
			...(options.viewport === undefined ? {} : { viewport: options.viewport }),
			...(options.expectErrors === undefined ? {} : { expectErrors: options.expectErrors }),
		},
		async ({ pi: PI, place: make, role, things }) => {
			const kind = (name: string) => ({ name: ids.kind(name) });
			const A = await make("App", PI, kind("roam-test-app.app"));
			const C = await make("Child", A, kind("roam-test-app.child"));
			const O = await make("Other", A, kind("roam-test-app.other"));
			const N = await make("Nested", A, kind("roam-test-app.nested"));
			const M = await make("Inner", N, kind("roam-test-app.child"));
			await make("Secret", PI);
			const by = { kind: "plugin", plugin: ids.plugin("pi.testing") } as const;
			const card = inA === undefined ? undefined : await things.make({ ...inA, workspace: A, input: {}, by });
			if (place !== "owner") await role({ A, C, O }[place], "editor");
			const tree: Tree = { PI, A, C, O, N, M, card };
			return { tree, address: typeof address === "string" ? address : address(tree) };
		},
	);
	page.render(<Root />);
	return { page, tree };
}

/** Where the page is. */
export const here = () => location.pathname + location.search;

/** Waits until the page is at `url`. */
export const at = (url: string) => waitFor(() => assert.equal(here(), url, `at ${url}`));

/** The address of the person's own modal route (`pi.chrome.me`) at `section` (none: its start) over the page `page`. */
export function meOver(page: string, section?: string): string {
	return `${page}${page.includes("?") ? "&" : "?"}modal=pi.chrome.me${section === undefined ? "" : `/${section}`}`;
}

/** Clicks what `selector` matches, once drawn. */
export async function press(page: ComponentPage, selector: string): Promise<void> {
	await page.user.click(await present(selector));
}

/** A host keeping the page's sign-in, as the host bridge says it in an app or a framing shell: no Sign out offered. */
export const HOST_KEEPS: PluginFacet<PiRoamPrincipal> = {
	name: "x-host-keeps",
	facet: defineFacet((_host, self) => {
		self.contribute(HostKeepsSignIn, true);
	}),
};
