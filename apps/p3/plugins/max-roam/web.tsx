// max-roam: the conversation UI of p2 Elanor (github.com/dgtlntv/p3: p2's server with a web UI rebuilt on Elanor),
// ported as two views of p3's: "Max roam" for a session (its transcript, steps and composer) and for a workspace (the
// whole app: a sidebar of its sessions, a new-session screen and the open session). The comments here call that app
// "p2 Elanor"; `PORT:` marks where this port differs from it. Nothing of p3's own rendering changes: the plugin only
// adds views, and its styles apply inside them alone (`[data-max-roam]`, p3-scope.css).

import "./p3-scope.css";
import { defineFacet, defineMessages, Translations } from "@earendil-works/p3/v1";
import type { ThingViewProps } from "@earendil-works/p3/v1/web";
import { Views } from "@earendil-works/p3/v1/web";
import { RoamSessionView } from "./session-view.tsx";
import { RoamWorkspaceView } from "./workspace-view.tsx";

const SESSION_KIND = "sessions.session";
const WORKSPACE_KIND = "things.workspace";

const messages = defineMessages("max-roam", {
	en: {
		view: "Max roam",
		workspaceView: "Max roam",
	},
});

function RoamView(props: ThingViewProps) {
	return <RoamSessionView key={props.thing} session={props.thing} />;
}

export default defineFacet((_host, self) => {
	self.contribute(Views, [
		{
			view: "max-roam.session",
			title: messages.message("view"),
			area: "main",
			for: { kind: "thing", thingKind: SESSION_KIND },
			View: RoamView,
		},
		{
			view: "max-roam.workspace",
			title: messages.message("workspaceView"),
			area: "page",
			for: { kind: "thing", thingKind: WORKSPACE_KIND },
			View: RoamWorkspaceView,
		},
	]);
	self.contribute(Translations, messages.translations);
});
