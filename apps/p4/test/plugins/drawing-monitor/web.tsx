// The drawing monitor (test code; `test/app-links.test.ts`): a page hold, outside every view, writing on the document
// what the page's chrome parts read: the app drawing the page (`useDrawingApp`, `data-drawing`, "none" for none),
// whether the registry has the app `other.app` (`data-registered`: "true", "false", "unknown" while it loads) and how
// many registrations of it the page has seen (`data-registrations`: a reload of its plugin makes a new one).

import { defineFacet } from "@earendil-works/p4/v1";
import { Apps, pageHold, useRegistry } from "@earendil-works/p4/v1/web";
import { useDrawingApp } from "@earendil-works/p4/v1/web/kit";
import { useLayoutEffect, useRef } from "react";

export default defineFacet((_host, self) => {
	pageHold(self, Monitor);
});

/** Writes what it reads on the document (see the file's head). Renders nothing. */
function Monitor() {
	const apps = useRegistry(Apps);
	const drawing = useDrawingApp();
	const seen = useRef(new WeakSet<object>());
	const count = useRef(0);
	useLayoutEffect(() => {
		const other = apps?.byId.get("other.app")?.value;
		if (other !== undefined && !seen.current.has(other)) {
			seen.current.add(other);
			count.current += 1;
		}
		const { dataset } = document.documentElement;
		dataset.registered = apps === undefined ? "unknown" : String(other !== undefined);
		dataset.registrations = String(count.current);
		dataset.drawing = drawing ?? "none";
	}, [drawing, apps]);
	return null;
}
