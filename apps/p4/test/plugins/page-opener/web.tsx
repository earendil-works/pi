// A page-level caller of the page's view host (test code, `plugins/chrome/test/`): a page hold, so it lives outside
// every view and on the chrome's own pages too (`/me`, an unknown address), that opens the workspace a test names
// through `useViewHost().openTarget`, the host's documented default with no provider above. A test dispatches
// `page-opener.open` on `window` with the workspace's id as `detail`; `data-page-opener` on the document marks it
// ready.

import { defineFacet, type WorkspaceId } from "@earendil-works/p4/v1";
import { pageHold, useViewHost } from "@earendil-works/p4/v1/web";
import { useEffect } from "react";

export default defineFacet((_host, self) => {
	pageHold(self, PageOpener);
});

/** Opens the workspace each `page-opener.open` event names. Renders nothing. */
function PageOpener() {
	const host = useViewHost();
	useEffect(() => {
		const open = (event: Event) =>
			host.openTarget({ kind: "workspace", workspace: (event as CustomEvent<string>).detail as WorkspaceId });
		window.addEventListener("page-opener.open", open);
		document.documentElement.dataset.pageOpener = "";
		return () => {
			window.removeEventListener("page-opener.open", open);
			delete document.documentElement.dataset.pageOpener;
		};
	}, [host]);
	return null;
}
