// The pad kind (`acme.pad.pad`): a text several people and agents edit at once. Read follows it (and shows the
// reader's cursor); Write edits it, replaces exact text in it (what an agent's tool calls) and includes Read. Data only:
// every facet imports it.
import { arr, editor, int, method, obj, participant, str, viewer } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { padPlugin } from "./plugin.ts";

/** A pad's one view (`acme.pad.pad`). */
export const PadView = padPlugin.view("pad");

/** The pad's shared text: its members `text`, `textOpen`, `textEdit`, `textSelect`, `textCursors`. */
export const PadText = padPlugin.text("text");

/** An exact replacement: `old` occurs in the text exactly once. */
const Replacement = obj({ old: str({ min: 1 }), new: str() });

/** A pad: its shared text. */
export const PadKind = padPlugin.thing("pad", {
	version: 1,
	make: { atLeast: editor },
	state: { ...PadText.state },
	methods: {
		...PadText.methods,
		/** Replaces exact text in the text now, merged with whoever types (an agent's edit); answers the row's counter. */
		replace: method(obj({ edits: arr(Replacement, { min: 1 }) }), int({ min: 0 })),
	},
	events: { ...PadText.events },
	ticks: {
		read: { label: messages.message("tickRead"), gives: [...PadText.reads], atLeast: viewer },
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "replace", ...PadText.writes],
			atLeast: participant,
		},
	},
});
