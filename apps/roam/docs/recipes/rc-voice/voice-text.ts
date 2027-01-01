// What the voice makes of a text (`VoiceText`). Other plugins get these functions from the running voice, so a change
// here reaches those built long ago.
import type { VoiceText } from "./contract.server.ts";

/** The functions `VoiceText` hands out. */
export const VOICE_TEXT: VoiceText = {
	spoken: ({ text }) =>
		text
			.replace(/https?:\/\/\S+/g, "")
			.replace(/\s+/g, " ")
			.trim(),
};
