// The transcript plugin's web facet: the session kind's view (`Views`, decision 59: the transcript and the session's
// things as panes), the composer, a message's sender line and its pictures other views place (`Components`), and its
// texts as `Translations` for whoever renders its view's title.

import { defineFacet, Translations } from "@earendil-works/p3/v1";
import { Components, componentOf } from "@earendil-works/p3/v1/web";
// Other plugins' web contracts by path, never through `/v1/web` (see `session-view.tsx`).
import { Views } from "../things/contract.web.tsx";
import { MessageComposer } from "./composer.tsx";
import { Composer, MessagePictures, SenderLine } from "./contract.web.tsx";
import { PictureGrid } from "./message-pictures.tsx";
import { MessageSenderLine } from "./message-sender.tsx";
import { messages } from "./messages.ts";
import { SessionView } from "./session-view.tsx";

/**
 * The session kind's name (the sessions plugin's `SessionKind`), whose view this is. By name: its contract file imports
 * the things plugin's files, and a file copied into this plugin's bundle may import only its own plugin's.
 */
const SESSION_KIND = "sessions.session";

export default defineFacet((_host, self) => {
	self.contribute(Views, [
		{
			view: "transcript.session",
			title: messages.message("view"),
			area: "main",
			for: { kind: "thing", thingKind: SESSION_KIND },
			View: SessionView,
		},
	]);
	self.contribute(Components, [
		componentOf(Composer, MessageComposer),
		componentOf(MessagePictures, PictureGrid),
		componentOf(SenderLine, MessageSenderLine),
	]);
	self.contribute(Translations, messages.translations);
});
