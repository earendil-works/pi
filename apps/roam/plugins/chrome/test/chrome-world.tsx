// The chrome's component tests' world on the real server: the test app's tree (`A`, opening with the test app, its
// children `C` and `O`, `N` below `A`, opening with the nested app) seen by Anna, an Editor of `A` only, on a page whose
// root is the chrome's.

import type { KindName, PiRoamPrincipal, PluginFacet, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import testApp from "../../../test/plugins/test-app/web.tsx";
import testHome from "../../../test/plugins/test-home/web.tsx";

const PLUGINS = { "test-home": testHome, "chrome-kinds": chromeKinds } as const;
const BY = { kind: "plugin", plugin: "test.maker" } as never;

export type Tree = {
	readonly PI: WorkspaceId;
	readonly A: WorkspaceId;
	readonly C: WorkspaceId;
	readonly N: WorkspaceId;
	readonly card: ThingId | undefined;
};

function Root() {
	const Frame = useRegistry(PageRoot);
	return Frame === undefined ? null : <Frame />;
}

export async function chromePage(options: {
	readonly address: (tree: Tree) => string;
	readonly plugins?: readonly (keyof typeof PLUGINS)[];
	readonly viewport?: Viewport;
	readonly inA?: { readonly kind: KindName; readonly name: string };
}): Promise<{ readonly page: ComponentPage; readonly tree: Tree }> {
	let tree: Tree | undefined;
	const facets: PluginFacet<PiRoamPrincipal>[] = [
		{ name: "test-app", facet: testApp },
		...(options.plugins ?? []).map((name) => ({ name, facet: PLUGINS[name] })),
	];
	const page = await componentPage({
		as: "outsider",
		viewport: options.viewport,
		builtIns: ["chrome", "things", "layout", "preferences"],
		facets,
		address: async ({ pi, person }, things) => {
			const make = (kind: string, workspace: WorkspaceId, name: string) =>
				things.makeWorkspace({ kind: ids.kind(kind), workspace, name, input: {}, by: BY });
			const A = await make("roam-test-app.app", pi, "App");
			const C = await make("roam-test-app.child", A, "Child");
			await make("roam-test-app.other", A, "Other");
			const N = await make("roam-test-app.nested", A, "Nested");
			await make("roam-test-app.child", N, "Inner");
			const card =
				options.inA === undefined
					? undefined
					: await things.make({ ...options.inA, workspace: A, input: {}, by: BY });
			await things.setRole({ workspace: A, party: { kind: "person", person }, role: "editor", source: BY, by: BY });
			tree = { PI: pi, A, C, N, card };
			return options.address(tree);
		},
	});
	page.render(<Root />);
	return { page, tree: tree! };
}
