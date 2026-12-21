// The driver's test page (`test/browser.test.ts`): the page's one slot filled with what a test of the driver needs:
// the address shown live, a button that pushes a history entry, a field whose text it echoes, and a button that logs
// an error.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect, useState } from "react";

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, PageProbe);
});

/** The probe's page. */
function PageProbe() {
	const [path, setPath] = useState(location.pathname);
	const [text, setText] = useState("");
	useEffect(() => {
		const changed = () => setPath(location.pathname);
		addEventListener("popstate", changed);
		return () => removeEventListener("popstate", changed);
	}, []);
	return (
		<main data-probe>
			<p data-probe-path>{path}</p>
			<button
				type="button"
				data-probe-push
				onClick={() => {
					history.pushState(null, "", `${location.pathname}/next`);
					setPath(location.pathname);
				}}
			>
				push
			</button>
			<input data-probe-input value={text} onChange={(event) => setText(event.target.value)} />
			<p data-probe-echo>{text}</p>
			<button type="button" data-probe-error onClick={() => console.error("probe: an error")}>
				error
			</button>
		</main>
	);
}
