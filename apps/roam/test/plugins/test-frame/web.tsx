// The test app's page frame (test code, plain elements with `data-` hooks): the page's holds (`pageHold`, as every
// frame renders them for the page's life: the things plugin's bind the page's view host) and the page's one slot
// showing the page host (`usePageView` once, `PageView` given what still draws, `useDrawnPage`), its decision's kind,
// target and area as `data-`. The page
// tests of the page host and hosting load it beside the test app; the chrome's own tests load the chrome instead. It
// counts the page's registry reads by registry name (`window.registryReads`), for the cases that pin what a component
// subscribes to.

import { defineFacet, type Registry } from "@earendil-works/pi-roam/v1";
import { PageView, useHost, usePageView, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageHolds, PageRoot, useDrawnPage } from "@earendil-works/pi-roam/v1/web/kit";

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, Frame);
});

/** The page's registry reads by registry name, as `Frame` counts them. */
type Counted = { registryReads?: Record<string, number> };

/** The page: its holds, what the page host decided, its target and area as `data-`, and its view. */
function Frame() {
	const host = useHost();
	const counted = window as unknown as Counted;
	if (counted.registryReads === undefined) {
		const reads: Record<string, number> = {};
		counted.registryReads = reads;
		const registry = host.registry.bind(host);
		host.registry = ((R: Registry<unknown, unknown>, ...rest: [never, never?]) => {
			reads[R.name] = (reads[R.name] ?? 0) + 1;
			return registry(R, ...rest);
		}) as typeof host.registry;
	}
	const holds = useRegistry(PageHolds) ?? [];
	const page = usePageView();
	// What the page still draws, as every frame gives `PageView`: the page shown last while the next address loads.
	const drawn = useDrawnPage(page);
	const target =
		(page.kind === "target" || page.kind === "app") && page.target !== undefined ? page.target : undefined;
	return (
		<>
			{holds.map(({ key, component: Hold }) => (
				<Hold key={key} />
			))}
			<main
				data-frame={page.kind}
				data-target={target === undefined ? "" : JSON.stringify(target)}
				data-area={page.kind === "target" ? page.area : ""}
			>
				<PageView current={drawn === page} page={drawn} />
			</main>
		</>
	);
}
