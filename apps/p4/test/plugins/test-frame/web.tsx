// The test app's page frame (test code, plain elements with `data-` hooks): the page's holds (`pageHold`, as every
// frame renders them for the page's life: the things plugin's bind the page's view host) and the page's one slot
// showing the page host (`usePageView` once, `PageView`), its decision's kind, target and area as `data-`. The page
// tests of the page host and hosting load it beside the test app; the chrome's own tests load the chrome instead.

import { defineFacet } from "@earendil-works/p4/v1";
import { PageHolds, PageRoot, PageView, usePageView, useRegistry } from "@earendil-works/p4/v1/web";

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, Frame);
});

/** The page: its holds, what the page host decided, its target and area as `data-`, and its view. */
function Frame() {
	const holds = useRegistry(PageHolds) ?? [];
	const page = usePageView();
	const target =
		(page.kind === "target" || page.kind === "app") && page.target !== undefined ? page.target : undefined;
	return (
		<>
			{holds.map(({ key, Hold }) => (
				<Hold key={key} />
			))}
			<main
				data-frame={page.kind}
				data-target={target === undefined ? "" : JSON.stringify(target)}
				data-area={page.kind === "target" ? page.area : ""}
			>
				<PageView page={page} />
			</main>
		</>
	);
}
