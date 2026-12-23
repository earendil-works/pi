// What the servers of `set-up-alone.tsx` start with, never put back: each case has its own.
import type { ComponentServer } from "../../src/api/v1/testing/in-page/server-setup.ts";

export const server = (): ComponentServer => ({
	env: { SET_UP_ONCE: "yes" },
	close: () => console.log("closed after"),
});
