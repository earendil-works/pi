// What the servers of `set-up-kept.tsx` start with, put back after each case: a supervisor hearing what they ask, and a
// variable of the environment.
import type { ComponentServer } from "../../src/api/v1/testing/in-page/server-setup.ts";

/** What the servers asked their supervisor for since the last case. */
export const ends: string[] = [];

export function server(): ComponentServer {
	return {
		options: { supervised: ({ kind }) => ends.push(kind) },
		env: { SET_UP: "for its servers" },
		reset: () => void ends.splice(0),
	};
}
