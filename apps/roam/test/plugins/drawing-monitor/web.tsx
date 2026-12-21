// The drawing monitor (test code; `test/app-links.test.ts`): a page hold, outside every view, writing on the document
// what the page's chrome parts read: the app drawing the page (`useDrawingApp`, `data-drawing`, "none" for none),
// whether the registry has the app `other.app` (`data-registered`: "true", "false", "unknown" while it loads) and how
// many registrations of it the page has seen (`data-registrations`: a reload of its plugin makes a new one), counted
// for the page's life, across the page mounted anew at each apply's end (this plugin is never applied in the tests).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Apps, pageHold, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useDrawingApp } from "@earendil-works/pi-roam/v1/web/kit";
import { useLayoutEffect } from "react";

export default defineFacet((_host, self) => {
	pageHold(self, Monitor);
});

/** The registrations of `other.app` seen, and how many. */
const seen = { registrations: new WeakSet<object>(), count: 0 };

/** Writes what it reads on the document (see the file's head). Renders nothing. */
function Monitor() {
	const apps = useRegistry(Apps);
	const drawing = useDrawingApp();
	useLayoutEffect(() => {
		const other = apps?.byId.get("other.app")?.value;
		if (other !== undefined && !seen.registrations.has(other)) {
			seen.registrations.add(other);
			seen.count += 1;
		}
		const { dataset } = document.documentElement;
		dataset.registered = apps === undefined ? "unknown" : String(other !== undefined);
		dataset.registrations = String(seen.count);
		dataset.drawing = drawing ?? "none";
	}, [drawing, apps]);
	return null;
}
