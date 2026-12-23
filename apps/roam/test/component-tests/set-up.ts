// What the servers of `set-up-kept.tsx` start with, put back after each case: a supervisor hearing what they ask, a
// variable of the environment, and a device policy that counts only at a start.
import type { ComponentServer } from "../../src/api/v1/testing/in-page/server-setup.ts";

/** What the servers asked their supervisor for since the last case. */
export const ends: string[] = [];

export function server(): ComponentServer {
	return {
		options: { supervised: ({ kind }) => ends.push(kind) },
		policy: { "pi.json": { plugins: { ownFolder: false } } },
		env: { SET_UP: "for its servers" },
		reset: () => void ends.splice(0),
	};
}
