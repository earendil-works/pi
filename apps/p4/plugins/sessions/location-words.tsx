// A location in plain words: the machine and the folder, as `~/…` below the machine's home once that home is known
// (in a sentence the folder's name alone, the home as "Home", its full path where the phrase shows it). The home is
// `Files`' followed `home` (it reaches the machine as the person holds it; one reference per page); a home that can't be
// had leaves full paths, and says so where a choice depends on it.

import { type FolderPath, fromHome, lastName, type WorkspaceId } from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import type { Location } from "@earendil-works/p4/v1/harness";
import { ComputerIcon, useHeld, useMessages, useMessageText, useThings } from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { useMemo } from "react";
import type { LocationPickerProps } from "./contract.web.ts";
import styles from "./location-picker.module.css";
import { messages } from "./messages.ts";

/**
 * A location in plain words: the machine and the folder (a pill and an icon's tooltip: machine first; a phrase:
 * "webshop on 🖥 build-box", the folder's name alone, the home "Home", "on" marked `data-sessions-location-joiner` for
 * the sentence's quiet words, on This device while it is the only machine the folder alone; a row: folder first; a
 * header's line: machine first, on This device the folder alone, as the session's read-only line), the folder as `~/…` below the machine's home once known (`useLocationFolder`); `null`
 * This device's home (`~`, "Home" in a phrase), or `empty`'s words.
 */
export function LocationWords({
	workspace,
	value,
	empty,
	look,
}: Pick<LocationPickerProps, "workspace" | "value" | "empty" | "look">) {
	const text = useMessageText();
	// `empty`'s words need nothing held.
	if (value === null && empty !== undefined) return <>{text(empty)}</>;
	return <Words look={look} value={value} workspace={workspace} />;
}

/** The machine and the folder (see `LocationWords`), read from the machines, This device and the machine's home. */
function Words({ workspace, value, look }: Pick<LocationPickerProps, "workspace" | "value" | "look">) {
	const { t } = useMessages(messages);
	const machinesHold = useMachines(workspace);
	const machines = machinesHold.kind === "ready" ? machinesHold.rows : undefined;
	const device = useThisDevice(workspace);
	const folder = useLocationFolder(workspace, value);
	// A machine no row names any more (deleted, out of reach): said so, once the machines are known.
	const machine =
		value === null
			? t("thisDevice")
			: (machines?.find((row) => row.machine === value.machine)?.name ??
				(machines === undefined ? "" : t("machineGone")));
	if (look === "row") return <>{t("machineFolder", folder.short, machine)}</>;
	// This device is where p4 runs: on a header's line, and in a phrase while no other machine is there to pick, its
	// folder alone says where (a phrase names no machine before the machines are known: most Pis have one).
	const here = value === null || value.machine === device;
	if (look === "phrase" && here && (machines === undefined || machines.length <= 1)) return <>{folder.name}</>;
	// The folder by its name, the computer icon marking the machine: "webshop on 🖥 build-box".
	if (look === "phrase")
		return (
			<>
				{folder.name} <span data-sessions-location-joiner="">{t("onJoiner")}</span>{" "}
				<ComputerIcon className={styles.machineIcon} />
				{machine}
			</>
		);
	return <>{look === "line" && here ? folder.short : t("machineFolder", machine, folder.short)}</>;
}

/**
 * A location's folder in words: as `~` or `~/…` below its machine's home once known (`short`); by its name in a
 * sentence (`name`: "Home" for a home, a `~` reading on no Windows machine; a root, having no name, as it is); and as
 * its full path (`path`: `null` as This device's home once known, "Home" until then).
 */
export type LocationFolder = { readonly short: string; readonly name: string; readonly path: string };

/** Location `value`'s folder in words (`LocationFolder`), read from its machine's home (This device's for `null`). */
export function useLocationFolder(workspace: WorkspaceId, value: Location | null): LocationFolder {
	const { t } = useMessages(messages);
	const device = useThisDevice(workspace);
	const home = useHome(workspace, value?.machine ?? device);
	if (value === null) return { short: HOME, name: t("home"), path: home.kind === "known" ? home.home : t("home") };
	const short = shortened(value.folder, home);
	return { short, name: short === HOME ? t("home") : lastName(value.folder) || value.folder, path: value.folder };
}

/** This device's machine where `workspace` is, once its row is known. */
export function useThisDevice(workspace: WorkspaceId): MachineId | undefined {
	const devices = useThings(workspace, { kind: ThisDevice });
	// This device implements the machine interface: its thing's id is a machine's, which the row types as its kind.
	return devices.kind === "ready" ? (devices.rows[0]?.thing as MachineId | undefined) : undefined;
}

/** How a home folder reads. */
export const HOME = "~";

/** A machine's home as the page has it: being asked, known, or not to be had (its words, where the failure gave some). */
export type Home =
	| { readonly kind: "asking" }
	| { readonly kind: "known"; readonly home: FolderPath }
	| { readonly kind: "failed"; readonly error: string | undefined };

/** `folder` as `~` or `~/…` when it is the known home or below it, else as it is. */
export function shortened(folder: string, home: Home): string {
	return (home.kind === "known" ? fromHome(folder, home.home) : undefined) ?? folder;
}

/**
 * Machine `machine`'s home (`Files { workspace, machine }`'s followed `home`): asking for none and while it loads;
 * failed when the hold or its read failed, or the reader is kept out (the words then show full paths, the choices say
 * so).
 */
export function useHome(workspace: WorkspaceId, machine: MachineId | undefined): Home {
	const hold = useHeld(Files, machine === undefined ? undefined : { workspace, machine }, READ_HOME);
	const text = useMessageText();
	const read = hold.kind === "ready" ? hold.held.data.home : undefined;
	const known = read?.kind === "found" ? read.home : undefined;
	// The hold refused, the reader kept out, or the home's read failed: its words (Files' message, else its own).
	const refused =
		hold.kind === "failed"
			? hold.error
			: hold.kind === "unavailable"
				? hold.why
				: read?.kind === "failed"
					? read.message === undefined
						? read.details
						: text(read.message)
					: undefined;
	const failed = hold.kind === "failed" || hold.kind === "unavailable" || read?.kind === "failed";
	return useMemo((): Home => {
		if (failed) return { kind: "failed", error: refused };
		return known === undefined ? ASKING : { kind: "known", home: known };
	}, [failed, refused, known]);
}

const ASKING = { kind: "asking" } as const;

/** What the words read of a machine's `Files`: its home. */
const READ_HOME = ["home"] as const;
