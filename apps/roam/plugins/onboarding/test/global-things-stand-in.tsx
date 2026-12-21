// A stand-in for Home's `GlobalThingsOf` for the tour's page stand-ins: Global's things as the page lists them (the
// providers apart by their interface, Session defaults told by kind), each in effect, with no badge and no icon; no
// Radius thing. Home's own rules (in effect, its order) are Home's tests'.

import { ModelProviderV5 } from "@earendil-works/pi-roam/v1/providers";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { componentOf, useThings } from "@earendil-works/pi-roam/v1/web";
import {
	type GlobalThing,
	type GlobalThings,
	GlobalThingsOf,
	type GlobalThingsOfProps,
} from "@earendil-works/pi-roam/v1/web/home";
import { useMemo } from "react";

/** The stand-in (see the file's head). */
function GlobalThingsStandIn({ pi, children }: GlobalThingsOfProps) {
	const listed = useThings(pi, { from: "here" });
	const global = useMemo((): GlobalThings => {
		if (listed.kind !== "ready") return listed.kind === "failed" ? { kind: "failed", error: listed.error } : listed;
		const things: GlobalThing[] = [];
		const providers: GlobalThing[] = [];
		for (const row of listed.rows) {
			if (!row.letIn || row.hidden) continue;
			(row.implements === ModelProviderV5.name ? providers : things).push({
				thing: row.thing,
				kind: row.kind,
				name: row.name,
				Icon: NoIcon,
				effect: ON,
				badge: "none",
				defaults: row.kind === SessionDefaultsKind.name,
			});
		}
		return { kind: "ready", things, providers, radius: undefined };
	}, [listed]);
	return children(global);
}

function NoIcon() {
	return null;
}

const ON = { kind: "on" } as const;

/** The stand-in as a page's component. */
export const GLOBAL_THINGS = componentOf(GlobalThingsOf, GlobalThingsStandIn);
