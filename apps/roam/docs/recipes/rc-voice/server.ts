// The voice on the server: version 3, and both versions before it. Open to everybody signed in, as anyone may make it
// speak: a contract that reads files, spends money or shows what is someone's says who may hold it (`admit`).
import { defineFacet, type Static } from "@earendil-works/pi-roam/v1";
import { VoiceText } from "./contract.server.ts";
import { type Line, VoiceV3 } from "./contract.ts";
import { serveSounds } from "./sounds.ts";
import { speakLines } from "./speaking.ts";
import { VOICE_TEXT } from "./voice-text.ts";

export default defineFacet((host) => {
	serveSounds(host);
	host.serve(VoiceText, { compose: () => VOICE_TEXT });
	host.serve(
		VoiceV3,
		// Its params, who holds it, and `self`, what it is made of.
		(_params, _principal, self) => {
			const last = self.writable<Static<typeof Line>>({ text: "" });
			return {
				last: self.derive([last], ([line]) => line),
				speakAll: async ({ lines }) => {
					last.set(lines.at(-1) ?? { text: "" });
					return speakLines(lines);
				},
			};
		},
		{
			accepts: {
				// `speak` is gone from version 3: a caller built against an older one gets it through `speakAll`. `call`
				// takes that version's arguments and answers its result; `current` is what the function above returned.
				1: {
					state: { last: (current) => current.text },
					methods: { speak: { call: ({ text }, ctx, current) => current.speakAll({ lines: [{ text }] }, ctx) } },
				},
				2: {
					state: { last: (current) => current.text },
					methods: { speak: { call: (line, ctx, current) => current.speakAll({ lines: [line] }, ctx) } },
				},
			},
		},
	);
});
