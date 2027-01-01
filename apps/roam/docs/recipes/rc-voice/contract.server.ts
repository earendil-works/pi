// What other plugins' server code adds to the voice, sounds it can play, and what it asks of it: how a text is said. A
// registry has no `evolve` and no fingerprint: each version is declared whole, the older one kept as it was released.
import { voicePlugin } from "./plugin.ts";

/** A sound as 1.5.0 released it, there named `Sound`: its name and its file's address. */
export type SoundV1 = { readonly name: string; readonly url: string };

/** Released with 1.5.0, there named `Sounds`: a plugin adds its sounds, a reader gets the list of all. */
export const SoundsV1 = voicePlugin.registry<readonly SoundV1[], readonly SoundV1[]>("sounds", { version: 1 });

/** A sound since 1.6.0. `loops` came with 1.7.0: optional, so the version stayed, and a reader takes it as maybe missing. */
export type Sound = SoundV1 & { readonly seconds: number; readonly loops?: boolean };

/** Released with 1.6.0: a sound says how long it is, a reader finds one by its name. */
export const Sounds = voicePlugin.registry<readonly Sound[], ReadonlyMap<string, Sound>>("sounds", { version: 2 });

/** What the voice makes of a text. These are the running voice's functions, whatever plugin asks. */
export type VoiceText = {
	/** `text` as the voice says it: without the addresses in it. */
	spoken(of: { readonly text: string }): string;
};

/**
 * What the voice makes of a text, for other plugins' server code (see the type). Read `.value` at each call: a function
 * kept from it is the old one once the voice is updated.
 */
export const VoiceText = voicePlugin.registry<never, VoiceText>("text", { version: 1 });
