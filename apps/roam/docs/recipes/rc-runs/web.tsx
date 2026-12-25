// The runs plugin on the page: its components in the transcript's places; its texts.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { MessageFoot, RunHead, RunLine } from "@earendil-works/pi-roam/v1/web/transcript";
import { MessageLink } from "./message-link.tsx";
import { messages } from "./messages.ts";
import { Speaker } from "./run-head.tsx";
import { RunSteps } from "./run-steps.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Components, [
		componentOf(RunHead, Speaker, { replaces: true }),
		componentOf(MessageFoot, MessageLink, { replaces: true }),
		componentOf(RunLine, RunSteps, { replaces: true }),
	]);
	self.contribute(Translations, messages.translations);
});
