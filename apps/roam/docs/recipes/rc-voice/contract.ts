// What other plugins call: each version as it was released, the older ones never edited, the newest last. A plugin that
// imports this file gets a copy of it as it was then.
import { arr, evolve, int, method, obj, opt, Server, str } from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "./plugin.ts";

/** How long speaking takes. */
const Spoken = obj({ seconds: int() });

/** Released with 1.0.0, there named `Voice`. `last`: what was spoken last. */
export const VoiceV1 = voicePlugin.remote("voice", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { last: str() },
	methods: { speak: method(obj({ text: str() }), Spoken) },
});

/** A text to speak, in a voice of its own if it has one. */
export const Line = obj({ text: str(), voice: opt(str()) });

/** Released with 1.5.0: `speak` takes an optional `voice`; `speakAll` is new. */
export const VoiceV2 = evolve(VoiceV1, (e) =>
	e.args("speak", Line).addMethod("speakAll", obj({ lines: arr(Line) }), Spoken),
);

/** Released with 1.6.0: `speak` is gone, `speakAll` does it; `last` says the voice too. */
export const VoiceV3 = evolve(VoiceV2, (e) => e.removeMethod("speak").state("last", Line));

/** The newest: what a plugin written now imports. */
export const Voice = VoiceV3;
