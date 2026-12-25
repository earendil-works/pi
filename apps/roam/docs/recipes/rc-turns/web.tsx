// The turns plugin on the page: its components in the transcript's places; its texts.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { MessageFoot, RunLine, TurnHead } from "@earendil-works/pi-roam/v1/web/transcript";
import { MessageLink } from "./message-link.tsx";
import { messages } from "./messages.ts";
import { RunSteps } from "./run-steps.tsx";
import { Speaker } from "./turn-head.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Components, [
		componentOf(TurnHead, Speaker, { replaces: true }),
		componentOf(MessageFoot, MessageLink, { replaces: true }),
		componentOf(RunLine, RunSteps, { replaces: true }),
	]);
	self.contribute(Translations, messages.translations);
});
