// What other plugins' server code adds to the voice: sounds it can play. A registry has no `evolve` and no fingerprint:
// each version is declared whole, the older one kept as it was released.
import { voicePlugin } from "./plugin.ts";

/** A sound as 1.5.0 released it: its name and its file's address. */
export type SoundV1 = { readonly name: string; readonly url: string };

/** Released with 1.5.0: a plugin adds its sounds, a reader gets the list of all. */
export const SoundsV1 = voicePlugin.registry<readonly SoundV1[], readonly SoundV1[]>("sounds", { version: 1 });

/** A sound since 1.6.0. `loops` came with 1.7.0: optional, so the version stayed, and a reader takes it as maybe missing. */
export type Sound = SoundV1 & { readonly seconds: number; readonly loops?: boolean };

/** Released with 1.6.0: a sound says how long it is, a reader finds one by its name. */
export const Sounds = voicePlugin.registry<readonly Sound[], ReadonlyMap<string, Sound>>("sounds", { version: 2 });
