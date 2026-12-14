// Which steps of Home's Radius card the owner put off with "Not now", per person on this device (a stored page slot, a
// part per step): a step put off shows as one line, from which it opens again.

import { bool } from "@earendil-works/p4/v1";
import { usePageSlot } from "@earendil-works/p4/v1/web";
import { radiusWeb } from "./web-plugin.ts";

/** A step of the card that can be put off: signing in, or turning remote access on. */
export type SetupStep = "signIn" | "remote";

/** Whether each step is put off, a part per step. */
const Later = radiusWeb.pageSlot("later", { initial: false, stored: { version: 1, schema: bool() } });

/** Whether `step` is put off on this device, and putting it off or opening it again. */
export function useLater(step: SetupStep): readonly [boolean, (later: boolean) => void] {
	return usePageSlot(Later, step);
}
