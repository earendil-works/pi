// What other plugins' server code adds to the voice: sounds it can play.
import { voicePlugin } from "./plugin.ts";

/** A sound: its name and its file's address. */
export type Sound = { readonly name: string; readonly url: string };

/** The sounds: a plugin adds its own, a reader gets the list of all. */
export const Sounds = voicePlugin.registry<readonly Sound[], readonly Sound[]>("sounds", { version: 1 });
