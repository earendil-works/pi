// The voice's registry of sounds: version 2, and both ways for a plugin built against version 1.
import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { type Sound, Sounds, type SoundV1 } from "./contract.server.ts";

/** Serves `Sounds`, the first plugin by name keeping a name two give. */
export function serveSounds(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Sounds, {
		compose: (table) => {
			const sounds = new Map<string, Sound>();
			for (const { value } of table)
				for (const sound of value) if (!sounds.has(sound.name)) sounds.set(sound.name, sound);
			return sounds;
		},
		accepts: {
			1: {
				// What a version 1 plugin adds, as version 2 has it: nobody said how long it is.
				contribution: (old: readonly SoundV1[]) => old.map((sound) => ({ ...sound, seconds: 0 })),
				// What a version 1 reader gets: the list it knows.
				value: (sounds): readonly SoundV1[] => [...sounds.values()].map(({ name, url }) => ({ name, url })),
			},
		},
	});
}
