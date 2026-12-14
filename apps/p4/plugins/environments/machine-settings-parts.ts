// What other plugins add to every machine's Settings part (target §7): a registry of parts, each drawn at the end of
// a machine kind's Settings part (This device's, the SSH host's, the Radius machine's) by `MachineSettingsExtras`, in
// plugin order. A part gets the workspace the Settings are seen from, the machine, and whether to show values only; it
// holds what it shows itself (the terminals plugin's kept terminals: `MachineTerminals`) and draws nothing for a
// person its own objects don't admit. Through `/v1/web`: a machine kind's web facet and a contributing plugin's import
// it from there.

import type { ComposeContext, RegistryTable, WorkspaceId } from "@earendil-works/p4/v1";
import { useRegistry } from "@earendil-works/p4/v1/web";
import { type ComponentType, createElement, Fragment } from "react";
import type { MachineId } from "./contract.ts";
import { environmentsPlugin } from "./plugin.ts";

/** What a machine's Settings part hands each added part. */
export type MachineSettingsPartProps = {
	/** Where the Settings are seen from. */
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	/** Show values only (the screen writes elsewhere). */
	readonly readOnly: boolean;
};

/** One plugin's part of every machine's Settings: its name (`<plugin>.<short>`) and its component. */
export type MachineSettingsPart = {
	readonly part: string;
	readonly component: ComponentType<MachineSettingsPartProps>;
};

/** The parts added to every machine's Settings, in plugin order; each plugin contributes one. */
export const MachineSettingsParts = environmentsPlugin.registry<MachineSettingsPart, readonly MachineSettingsPart[]>(
	"machine-settings-parts",
	{ version: 1 },
);

/** Composes `MachineSettingsParts`: every contribution, in plugin order; a part name given twice keeps the first. */
export function composeMachineSettingsParts(
	table: RegistryTable<MachineSettingsPart>,
	{ report }: ComposeContext,
): readonly MachineSettingsPart[] {
	const parts: MachineSettingsPart[] = [];
	const taken = new Map<string, string>();
	for (const { value, plugin } of table) {
		const first = taken.get(value.part);
		if (first !== undefined) {
			report({ message: `machine settings part "${value.part}" is contributed twice`, plugins: [first, plugin] });
			continue;
		}
		taken.set(value.part, plugin);
		parts.push(value);
	}
	return parts;
}

/**
 * Every added part for `machine` seen from `workspace`: what a machine kind's Settings part ends with. Written without
 * JSX: the base's modules are plain TypeScript, which Node loads as it is.
 */
export function MachineSettingsExtras(props: MachineSettingsPartProps) {
	const parts = useRegistry(MachineSettingsParts) ?? NO_PARTS;
	return createElement(
		Fragment,
		null,
		parts.map(({ part, component: Settings }) =>
			createElement("div", { "data-machine-settings-part": part, key: part }, createElement(Settings, props)),
		),
	);
}

/** No parts: one value. */
const NO_PARTS: readonly MachineSettingsPart[] = [];
