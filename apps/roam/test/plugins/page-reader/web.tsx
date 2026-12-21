// A second reader of the page (test code, `plugins/chrome/test/`): a page hold rendering a component that calls
// `usePageView()`, as an app's own items do to hand its chrome the `page`. It marks what it reads on the
// document (`data-page-reader`: the page's kind) and unmounts on `page-reader.hide`; the page's view host must not
// depend on it.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { pageHold, usePageView } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";

export default defineFacet((_host, self) => {
	pageHold(self, ReaderHold);
});

/** The reader, until `page-reader.hide`. */
function ReaderHold() {
	const [shown, setShown] = useState(true);
	useEffect(() => {
		const hide = () => setShown(false);
		window.addEventListener("page-reader.hide", hide);
		return () => window.removeEventListener("page-reader.hide", hide);
	}, []);
	return shown ? <Reader /> : null;
}

/** Reads the page and marks its kind. Renders nothing. */
function Reader() {
	const page = usePageView();
	useEffect(() => {
		document.documentElement.dataset.pageReader = page.kind;
		return () => {
			delete document.documentElement.dataset.pageReader;
		};
	}, [page.kind]);
	return null;
}
