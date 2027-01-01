// The rows an agent tools kind's page is made of, as names the page draws them by (component tokens): the running
// harness draws each (`manage-row.tsx`, `limit-row.tsx`) for its own pages and every other plugin's.

import { type CheckRow, type Owned, plugin, type SwitchRow } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { harnessPlugin } from "./plugin.ts";
import type { ManageOff } from "./tool-switches.ts";

/** The plugin's names on the page. */
const harnessWeb = plugin(harnessPlugin.name);

/** What a `LimitRow` takes: its presets, its value and how a value reads; read only without `onPick`. */
export type LimitRowProps = {
	readonly label: ReactNode;
	readonly description?: ReactNode;
	/** The values offered, in ascending order. */
	readonly presets: readonly number[];
	readonly value: number;
	/** A value as the person reads it (`2,000 lines`, `50 KB`). */
	readonly format: (value: number) => string;
	/** Hold further picks while saving without taking the trigger away. */
	readonly pending?: boolean;
	readonly onPick?: (value: number) => void;
	readonly data?: Readonly<Record<`data-${string}`, string | undefined>>;
};

/** A value picked among `presets` (and the value itself), shown as `format` reads it. */
export const LimitRow = harnessWeb.component<LimitRowProps>("limit-row");

/** What a `ManageRow` takes: the switches off, and its switch; read only without `onSwitch`. */
export type ManageRowProps = {
	readonly off: readonly string[];
	readonly onSwitch: ((on: boolean) => void) | undefined;
	/** The row it is drawn as: a live switch (the default), or a make form's checkbox. */
	readonly row?: typeof CheckRow | typeof SwitchRow;
};

/** "Agents in here can change this" over the switches off `off` (`data-switch="manage"`): last of a kind's switches. */
export const ManageRow = harnessWeb.component<ManageRowProps>("manage-row");

/** What a `ManageSetting` takes: the thing's hold, of a kind with `MANAGED`'s members. */
export type ManageSettingProps = {
	readonly held: Owned & { readonly can: object };
	readonly readOnly: boolean;
};

/** The `manage` switch of a Settings part's thing (`MANAGED`): shown with Read, flipped with Edit unless `readOnly`. */
export const ManageSetting = harnessWeb.component<ManageSettingProps>("manage-setting");

/** What a `ManageDraft` takes: the draft's switches off. */
export type ManageDraftProps = {
	readonly off: readonly string[];
	readonly blocked: boolean;
	readonly onChange: (off: ManageOff) => void;
};

/** The `manage` choice of a make form whose kind has `MANAGED`'s members, over the draft's switches off `off`. */
export const ManageDraft = harnessWeb.component<ManageDraftProps>("manage-draft");
