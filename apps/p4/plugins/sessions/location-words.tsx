// A location in plain words: the machine and the folder, as `~/…` below the machine's home once that home is known
// (in a sentence the folder's name alone, the home as "Home", its full path in the pill's tooltip). The home is
// `Files`' followed `home` (it reaches the machine as the person holds it; one reference per page); a home that can't be
// had leaves full paths, and says so where a choice depends on it.

import { type FolderPath, fromHome, lastName, type WorkspaceId } from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import { ComputerIcon, useHeld, useMessages, useMessageText, useThings } from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { useMemo } from "react";
import type { LocationPickerProps } from "./contract.web.ts";
import styles from "./location-picker.module.css";
import { messages } from "./messages.ts";

/**
 * A location in plain words: the machine and the folder (a pill and an icon's tooltip: machine first; a phrase:
 * "webshop on 🖥 build-box", the folder's name alone, the home "Home", "on" marked `data-sessions-location-joiner` for
 * the sentence's quiet words; a row: folder first; a header's line: machine first, on This device the folder alone, as
 * the session's read-only line), the folder as `~/…` below the machine's home once known; `null` This device's home
 * (`~`), or `empty`'s words.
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
	const home = useHome(workspace, value?.machine);
	const devices = useThings(workspace, { kind: ThisDevice });
	// A machine no row names any more (deleted, out of reach): said so, once the machines are known.
	const machine =
		value === null
			? t("thisDevice")
			: (machines?.find((row) => row.machine === value.machine)?.name ??
				(machines === undefined ? "" : t("machineGone")));
	const folder = value === null ? HOME : shortened(value.folder, home);
	if (look === "row") return <>{t("machineFolder", folder, machine)}</>;
	// The folder by its name, the home in words (a `~` reads on no Windows machine), the computer icon marking the
	// machine: "webshop on 🖥 build-box". A root has no name: it reads as it is.
	if (look === "phrase")
		return (
			<>
				{value === null || folder === HOME ? t("home") : lastName(value.folder) || value.folder}{" "}
				<span data-sessions-location-joiner="">{t("on")}</span> <ComputerIcon className={styles.machineIcon} />
				{machine}
			</>
		);
	// This device is where p4 runs: on a header's line its folder alone says where.
	const here = value === null || (devices.kind === "ready" && devices.rows.some((row) => row.thing === value.machine));
	return <>{look === "line" && here ? folder : t("machineFolder", machine, folder)}</>;
}

/**
 * A location's folder as a full path, where its words name it alone (the phrase's tooltip): `null` as This device's
 * home once known, else the home in words.
 */
export function LocationPath({ workspace, value }: Pick<LocationPickerProps, "workspace" | "value">) {
	const { t } = useMessages(messages);
	const devices = useThings(workspace, { kind: ThisDevice });
	// A `null` location is This device's home: its path is that machine's home. The rows are machines (`ThisDevice`
	// implements the machine interface), typed as their kind.
	const device = devices.kind === "ready" ? (devices.rows[0]?.thing as MachineId | undefined) : undefined;
	const home = useHome(workspace, value === null ? device : undefined);
	if (value !== null) return <>{value.folder}</>;
	return <>{home.kind === "known" ? home.home : t("home")}</>;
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
