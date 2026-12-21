// The device policy's restrictions as owners read them (target §4, "Policy"; `PolicyReportView`, the Policy sheet's
// restrictions): each layer's read, each kind's restriction and its problems, the layers' own problems. Value-free:
// no matcher and no value appears, only counts, layers and reasons. Built by the things store per install
// (`policy-store.ts`).

import {
	arr,
	int,
	KindName,
	MessageSchema,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
// The config layers straight from their file: `/v1` re-exports this module, a value read at load needs its source.
import { ConfigLayer } from "../api/v1/shared/config-layer.ts";
import { thingsPlugin } from "./plugin.ts";

/** An entry left out or a kind blocked, value-free: where (a pointer into the file) and why (`PolicyProblem`). */
export const PolicyProblemRow = obj({ layer: ConfigLayer, at: str(), why: MessageSchema });

/** The report (see the file's head). */
export const PolicyReport = obj({
	generation: int({ min: 0 }),
	layers: arr(obj({ layer: ConfigLayer, label: str(), read: oneOf("read", "absent", "held", "unreadable") })),
	kinds: arr(
		obj({
			name: KindName,
			restriction: opt(
				obj({
					make: oneOf("kind", "listed", "none"),
					allow: int({ min: 0 }),
					deny: int({ min: 0 }),
					by: oneOf("admin", "organization"),
				}),
			),
			problems: arr(PolicyProblemRow),
		}),
	),
	problems: arr(PolicyProblemRow),
});

/** The report (see the schema). */
export type PolicyReport = Static<typeof PolicyReport>;

/**
 * The installed policy's report, live, for owners (`admitOwner`): `null` until the things store installed one (it
 * does before it serves anything).
 */
export const PolicyReportView = thingsPlugin.remote("policy-report", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { report: union([nul(), PolicyReport]) },
});
