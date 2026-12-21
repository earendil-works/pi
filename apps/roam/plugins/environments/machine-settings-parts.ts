// What other plugins add to every machine's Settings part (target §7): a registry of parts, drawn in plugin order.
// A part holds what it shows itself and draws nothing for a person its own objects don't admit.

import { type ComposeContext, collectedByKey, type RegistryTable, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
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

/**
 * A part of every machine's Settings, a place registry's entry: at its `end` (after the machine kind's own rows), its
 * name (`<plugin>.<short>`) and its component.
 */
export type MachineSettingsPart = {
	readonly slot: "end";
	readonly part: string;
	readonly component: ComponentType<MachineSettingsPartProps>;
};

/** The parts added to every machine's Settings, in plugin order; a part name given twice keeps the first. */
// 2: entries as an array, each with `slot` (it was one entry per plugin, with no slot).
export const MachineSettingsParts = environmentsPlugin.registry<
	readonly MachineSettingsPart[],
	readonly MachineSettingsPart[]
>("machine-settings-parts", { version: 2 });

/** Composes `MachineSettingsParts` (see the registry). */
export function composeMachineSettingsParts(
	table: RegistryTable<readonly MachineSettingsPart[]>,
	{ report }: ComposeContext,
): readonly MachineSettingsPart[] {
	return Array.from(collectedByKey(table, (entry) => entry.part, report).values(), ({ value }) => value);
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
