// A kind as device policy reads it (target §4, "Policy"): its facts, built once per registration (`thingServer`
// carries them in `RegisteredKind.policy`), so a reader never assembles them. Declaration policy the types can't
// express is thrown here, at registration.

import type { KindName, Schema } from "@earendil-works/pi-roam/v1";
import type { KindInfo } from "./kind.ts";
import { checkWithholds } from "./locked-table.ts";

/** A kind as policy reads it (see the file's head). */
export type KindFacts = {
	readonly kind: KindName;
	readonly level: "thing" | "workspace";
	/** The interface it implements; `""`: none. */
	readonly implements: KindName | "";
	/** Whether it may be restricted (`policy.restrict`): `make` only, or `make` and what its things run. */
	readonly restrict: "none" | "make" | "runs";
	/**
	 * Whether it is a seeded kind (one thing per Pi, made by its plugin: This device, Session defaults). A seeded kind is
	 * never restricted, neither by its own entry nor through an interface it implements, whatever a layer says or
	 * whether it can be read: the seed exists whatever the policy (This device implements the machines' interface, and
	 * `make: "none"` on machines keeps it). Its values and lock are F2's.
	 */
	readonly seeded: boolean;
	/** F2: per settable field, `value.file`'s schema else `fields`' (a file's merged value is checked against it). */
	readonly values: Readonly<Record<string, Schema>> | undefined;
	/** F2: `lock.withholds`; lockable = defined. */
	readonly withholds: readonly string[] | undefined;
};

/** The parts of a kind's policy hooks (`PolicyHooks`, `hooks.ts`) its facts read. */
export type PolicyHooksRead = {
	readonly restrict?: { readonly runs?: unknown };
	readonly value?: {
		readonly fields: Readonly<Record<string, Schema>>;
		readonly file?: Readonly<Partial<Record<string, Schema>>>;
	};
	readonly lock?: { readonly withholds: readonly string[] };
};

/**
 * Thing kind `info`'s facts with its policy hooks `policy` (none: the kind has no policy part). Thrown at
 * registration: a seeded kind can't be restricted; values only for a seeded kind, a lock only over values, its
 * withheld ticks leaving every rung's set closed (`checkWithholds`).
 */
export function kindFactsOf(info: KindInfo, policy: PolicyHooksRead | undefined): KindFacts {
	const seeded = info.seed !== undefined;
	if (policy?.restrict !== undefined && seeded) throw new Error(`${info.name}: a seeded kind can't be restricted`);
	const value = policy?.value;
	if (value !== undefined && !seeded) throw new Error(`${info.name}: only a seeded kind takes values`);
	if (policy?.lock !== undefined) {
		if (value === undefined) throw new Error(`${info.name}: a lock needs values`);
		checkWithholds(info, policy.lock.withholds);
	}
	return {
		kind: info.name,
		level: "thing",
		implements: info.interface?.name ?? "",
		restrict: policy?.restrict === undefined ? "none" : policy.restrict.runs === undefined ? "make" : "runs",
		seeded,
		values:
			value === undefined
				? undefined
				: Object.fromEntries(
						Object.entries(value.fields).map(([field, schema]) => [field, value.file?.[field] ?? schema]),
					),
		withholds: policy?.lock?.withholds,
	};
}

/** Workspace kind `name`'s facts: never restrictable (an entry naming it is reported). */
export function workspaceFactsOf(name: KindName): KindFacts {
	return {
		kind: name,
		level: "workspace",
		implements: "",
		restrict: "none",
		seeded: false,
		values: undefined,
		withholds: undefined,
	};
}
