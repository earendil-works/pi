// A target's key (target §21): its kind and ids, one text per target, for a Map of targets and for the key a view host
// renders a target's view under (a host showing another target remounts its view: `HostedView`, `thingPage`'s views).
// Data only, in the base's page code (`/v1/web`).

import type { Target } from "@earendil-works/p4/v1/web";

/** `target`'s key: its kind and ids, joined by `/` (no id holds one). */
export function targetKey(target: Target): string {
	switch (target.kind) {
		case "workspace":
			return `w/${target.workspace}`;
		case "thing":
			return `t/${target.workspace}/${target.thing}`;
		case "person":
			return `p/${target.workspace}/${target.person}`;
		case "group":
			return `g/${target.workspace}/${target.group}`;
	}
}
