// The test app's page frame (test code, plain elements with `data-` hooks): the page's one slot showing the page host
// (`usePageView` once, `PageView`), its decision's kind, owner and area as `data-`. The page tests of the view order
// and hosting load it beside the test app; the chrome's own tests load the chrome instead.

import { defineFacet } from "@earendil-works/p4/v1";
import { PageRoot, PageView, usePageView } from "@earendil-works/p4/v1/web";

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, Frame);
});

/** The page: what the page host decided, its owner and area as `data-`, and its view. */
function Frame() {
	const page = usePageView();
	const owner = page.kind === "target" ? JSON.stringify(page.owner) : "";
	return (
		<main data-frame={page.kind} data-owner={owner} data-area={page.kind === "target" ? page.area : ""}>
			<PageView page={page} />
		</main>
	);
}
