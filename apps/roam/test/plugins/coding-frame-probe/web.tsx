// An app placing the coding app's session frame (`SessionFrame`, a component token of `/v1/web/coding`), as another
// app would: `roam-coding-frame-probe.app` (not listed) draws a frame for each session right in the address's workspace,
// side by side, so a page test sees each frame move on its own and the address left alone.

import { defineFacet, plugin, sessionOf, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type AppProps, appView, FolderIcon, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";

/** The maker of the probe's names. */
const frameProbePlugin = plugin("roam-coding-frame-probe");

/** The probe's app. */
const FrameProbeApp = frameProbePlugin.app("app");

/** The probe's one text. */
const messages = frameProbePlugin.messages({ en: { app: "Frame probe" } });

/** What the probe reads of the place: its children, with the first answer. */
const LEVEL = ["children"] as const;

/** The frames of the sessions right in the address's workspace. */
function FrameProbe({ path }: AppProps) {
	const place = path.at(-1)?.workspace;
	return place === undefined ? null : <Frames place={place} />;
}

/** A frame per session right in `place`, side by side. */
function Frames({ place }: { readonly place: WorkspaceId }) {
	const held = useWorkspace(place, LEVEL);
	const children = held.kind === "ready" ? held.held.data.children : undefined;
	const sessions = children?.rows.filter((row) => row.kind === SessionWorkspace.name) ?? [];
	return (
		<div data-test-frames={sessions.length} style={{ display: "flex", flex: 1, minBlockSize: 0 }}>
			{sessions.map((row) => (
				<div key={row.workspace} style={{ flex: 1, minInlineSize: 0 }}>
					<SessionFrame session={sessionOf(row.workspace)} />
				</div>
			))}
		</div>
	);
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, {
		id: FrameProbeApp,
		title: messages.message("app"),
		icon: FolderIcon,
		component: FrameProbe,
		listed: false,
	});
});
