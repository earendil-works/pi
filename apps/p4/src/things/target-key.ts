// A target's identity (target §21): its key, its kind and ids as one text per target, for a Map of targets and for the
// key a view host renders a target's view under (a host showing another target remounts its view: `HostedView`,
// `thingPage`'s views); and whether two targets are the same, field by field. Data only, in the base's page code
// (`/v1/web`).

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

/** Whether `a` and `b` name the same target, field by field. */
export function sameTarget(a: Target, b: Target): boolean {
	switch (a.kind) {
		case "workspace":
			return b.kind === "workspace" && a.workspace === b.workspace;
		case "thing":
			return b.kind === "thing" && a.workspace === b.workspace && a.thing === b.thing;
		case "person":
			return b.kind === "person" && a.workspace === b.workspace && a.person === b.person;
		case "group":
			return b.kind === "group" && a.workspace === b.workspace && a.group === b.group;
	}
}
