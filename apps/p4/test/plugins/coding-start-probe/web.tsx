// An app placing the coding app's start composer (`StartComposer`, a component token of `/v1/web/coding`), as another
// app would: `p4-coding-start-probe.app` (not listed) draws it at the address's workspace with an `onStarted` that
// marks the session its first message made (`data-test-started`), so a page test sees the session handed over and the
// address left alone.

import { defineFacet, plugin, type SessionId, Translations } from "@earendil-works/p4/v1";
import { type AppProps, appView, FolderIcon } from "@earendil-works/p4/v1/web";
import { StartComposer } from "@earendil-works/p4/v1/web/coding";
import { useState } from "react";

/** The maker of the probe's names. */
const startProbePlugin = plugin("p4-coding-start-probe");

/** The probe's app. */
const StartProbeApp = startProbePlugin.app("app");

/** The probe's one text. */
const messages = startProbePlugin.messages({ en: { app: "Start probe" } });

/** The start composer at the address's workspace, and the session it started, once it did. */
function StartProbe({ path }: AppProps) {
	const [started, setStarted] = useState<SessionId>();
	const place = path.at(-1)?.workspace;
	if (place === undefined) return null;
	return (
		<div>
			<StartComposer onStarted={setStarted} place={place} />
			{started === undefined ? null : <output data-test-started={started} />}
		</div>
	);
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, {
		id: StartProbeApp,
		title: messages.message("app"),
		icon: FolderIcon,
		component: StartProbe,
		listed: false,
	});
});
