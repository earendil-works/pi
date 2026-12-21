// The redirect probe's page (test code): its texts, and the page's one slot showing, for `?probe=form`, Auth's sign-in
// form for the probe's flow (its login flow with `?flow=login`), offering the methods `?methods=` lists
// (comma-separated; none: every method), the finished attempt's id shown (`[data-probe-done]`); for any other probe an
// empty page (`[data-probe-blank]`), signed in.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";
import { messages } from "./messages.ts";
import { LOGIN_FLOW, PROBE_FLOW } from "./own.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(PageRoot, RedirectProbe);
});

/** The probe's page. */
function RedirectProbe() {
	const [done, setDone] = useState("");
	const query = new URLSearchParams(location.search);
	const methods = query.get("methods")?.split(",");
	if (query.get("probe") !== "form") return <main data-probe-blank />;
	return (
		<main>
			<SignInForm
				flow={query.get("flow") === "login" ? LOGIN_FLOW : PROBE_FLOW}
				name="Probe"
				onDone={setDone}
				{...(methods === undefined ? {} : { methods })}
			/>
			<p data-probe-done>{done}</p>
		</main>
	);
}
