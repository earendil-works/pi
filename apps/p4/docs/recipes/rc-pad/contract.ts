// The pad kind (`acme.pad.pad`): a text several people and agents edit at once. Read follows it (and shows the
// reader's cursor); Write edits it and includes Read. Data only: every facet imports it.
import { editor, participant, viewer } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { padPlugin } from "./plugin.ts";

/** A pad's one view (`acme.pad.pad`). */
export const PadView = padPlugin.view("pad");

/** The pad's shared text: its members `text`, `textOpen`, `textEdit`, `textSelect`, `textCursors`. */
export const PadText = padPlugin.text("text");

/** A pad: its shared text. */
export const PadKind = padPlugin.thing("pad", {
	version: 1,
	make: { atLeast: editor },
	state: { ...PadText.state },
	methods: { ...PadText.methods },
	events: { ...PadText.events },
	ticks: {
		read: { label: messages.message("tickRead"), gives: [...PadText.reads], atLeast: viewer },
		write: { label: messages.message("tickWrite"), gives: ["read", ...PadText.writes], atLeast: participant },
	},
});
