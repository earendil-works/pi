// The `PluginInfo` and `OffPlugins` objects: what every signed-in person sees of the plugins, from the base's judged
// discovery. One plugin per `PluginInfo` (its row looked up by name in the snapshot's index, never a walk of the rows);
// the off names one small list. A session's agent and the server get none: workers get the off names with their
// scripts, server code reads `ServerRuntime.plugins.rows()`.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type P4Principal,
	type PluginName,
	type PluginRow,
	type Watchable,
} from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { OffPlugins, PluginInfo, type PluginInfoRow } from "./plugin-info.ts";

/** Serves `PluginInfo` and `OffPlugins` on `host`. */
export function servePluginInfo(host: FacetHost<P4Principal>): void {
	host.serve(
		PluginInfo,
		({ name }, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const discovery = self.follow((observer, ctx) => runtime.value.plugins.discovery(observer, ctx));
			// A derive's equal value sends nothing: an unchanged row keeps its holders' value.
			return { info: self.derive([discovery], () => infoOf(runtime.value.plugins.rows().byName(name))) };
		},
		{ admit: admitPerson },
	);
	host.serve(
		OffPlugins,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const discovery = self.follow((observer, ctx) => runtime.value.plugins.discovery(observer, ctx));
			return { names: self.derive([discovery], ([rows]) => offNames(rows.plugins)) };
		},
		{ admit: admitPerson },
	);
}

/** `row`'s manifest as everyone may see it, with its origin; `null` with no chosen row. */
function infoOf(row: PluginRow | undefined): PluginInfoRow | null {
	if (row?.manifest === undefined || row.manifest === null) return null;
	const { name, version, title, description, icon } = row.manifest;
	return { name, version, title, description, icon, origin: row.origin };
}

/** The names of the chosen plugins whose switch is off, sorted. */
function offNames(rows: readonly PluginRow[]): PluginName[] {
	const off: PluginName[] = [];
	for (const row of rows) {
		const on = row.switch === null || row.switch.kind === "required" || row.switch.on;
		if (row.verdict.kind === "chosen" && !on && row.manifest !== null) off.push(row.manifest.name);
	}
	return off.sort();
}

const NOT_A_PERSON: Admission<never> = deny("things: what a person sees of the plugins");

const PERSON: Admission<Record<string, never>> = allow({});

/** A signed-in person; anyone else (a session's agent, the server) denied. */
function admitPerson(
	_params: unknown,
	principal: P4Principal,
	_self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	return constant(principal.kind === "person" ? PERSON : NOT_A_PERSON);
}
