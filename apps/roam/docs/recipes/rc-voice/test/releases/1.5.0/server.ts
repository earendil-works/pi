// The voice on the server: version 2, and version 1 before it; and its first registry, of sounds.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Sounds } from "./contract.server.ts";
import { VoiceV2 } from "./contract.ts";
import { speakLines } from "./speaking.ts";

export default defineFacet((host) => {
	host.serve(Sounds, { compose: (table) => table.flatMap(({ value }) => value) });
	host.serve(
		VoiceV2,
		(_params, _principal, self) => {
			const last = self.writable("");
			return {
				last: self.derive([last], ([text]) => text),
				speak: async (line) => {
					last.set(line.text);
					return speakLines([line]);
				},
				speakAll: async ({ lines }) => {
					last.set(lines.at(-1)?.text ?? "");
					return speakLines(lines);
				},
			};
		},
		// Version 1's arguments as version 2 takes them: the same, `voice` left out. `speakAll` is new: nothing to map.
		{ accepts: { 1: { methods: { speak: { args: (old) => old } } } } },
	);
});
