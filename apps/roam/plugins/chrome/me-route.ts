// The piece of the person's own modal route, as the address has it: the chrome's alone. Other plugins ask for it
// (`MeAddress`), so a section it gains has its address for plugins built long ago.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { MeRoute, MeSection } from "./contract.web.ts";

/** The modal route's own sections by their one segment, in the order it lists them. */
const OWN: readonly Exclude<MeSection["kind"], "section">[] = ["profile", "preferences", "another-device", "sign-ins"];

/** A plugin's section's name: kebab case, as every short name. */
const SECTION_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/**
 * The piece of the person's own modal route: none at its start, else its section's segment: one of its own sections'
 * alone, or a plugin's section's name followed by that section's own segments (`inner`).
 */
export const meRoute: RouteShape<MeRoute> = {
	parse: (segments) => {
		const [segment, ...rest] = segments;
		if (segment === undefined) return { value: { kind: "start" }, inner: [] };
		// A segment read back from the address (a trust boundary): one of the own sections', alone, or a section's
		// name.
		const kind = OWN.find((each) => each === segment);
		if (kind !== undefined) return rest.length > 0 ? undefined : { value: { kind }, inner: [] };
		return SECTION_NAME.test(segment) ? { value: { kind: "section", name: segment }, inner: rest } : undefined;
	},
	format: (value) => (value.kind === "start" ? [] : value.kind === "section" ? [value.name] : [value.kind]),
};
