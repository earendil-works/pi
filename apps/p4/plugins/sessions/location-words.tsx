// A location in plain words (the folder picker's trigger, a read-only row, the choices' recent folders): the machine
// and the folder, the folder as `~/…` below the machine's home once that home is known (holding `Folders` reaches the
// machine and tells it).

import { type FolderPath, Folders, type MachineId, ThisDevice, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	useHeld,
	useLive,
	useMachines,
	useMessages,
	useMessageText,
	useThings,
	useWatch,
} from "@earendil-works/p4/v1/web";
import type { LocationPickerProps } from "./contract.web.ts";
import { messages } from "./messages.ts";

/**
 * A location in plain words: the machine and the folder (a pill: machine first; a row: folder first; a header's line:
 * machine first, on This device the folder alone, as the session's read-only line), the folder as `~/…` below the
 * machine's home once known; `null` This device's home (`~`), or `empty`'s words.
 */
export function LocationWords({
	workspace,
	value,
	empty,
	look,
}: Pick<LocationPickerProps, "workspace" | "value" | "empty" | "look">) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const machines = useMachines(workspace);
	const home = useHome(workspace, value?.machine);
	const devices = useThings(workspace, { kind: ThisDevice });
	if (value === null && empty !== undefined) return <>{text(empty)}</>;
	// A machine no row names any more (deleted, out of reach): said so, once the machines are known.
	const machine =
		value === null
			? t("thisDevice")
			: (machines?.find((row) => row.machine === value.machine)?.name ??
				(machines === undefined ? "" : t("machineGone")));
	const folder = value === null ? HOME : shortened(value.folder, home);
	if (look === "row") return <>{t("machineFolder", folder, machine)}</>;
	// This device is where p4 runs: on a header's line its folder alone says where.
	const here = value === null || (devices.kind === "ready" && devices.rows.some((row) => row.thing === value.machine));
	return <>{look === "line" && here ? folder : t("machineFolder", machine, folder)}</>;
}

/** How a home folder reads. */
export const HOME = "~";

/** `folder` as `~` or `~/…` when it is `home` or below it, else as it is. */
export function shortened(folder: string, home: FolderPath | null): string {
	if (home === null) return folder;
	if (folder === home) return HOME;
	return folder.startsWith(`${home}/`) ? `${HOME}${folder.slice(home.length)}` : folder;
}

/** Machine `machine`'s home once reached (held through `Folders` in `workspace`); none for none. */
export function useHome(workspace: WorkspaceId, machine: MachineId | undefined): FolderPath | null {
	const folders = useLive(useHeld(Folders, machine === undefined ? undefined : { workspace, machine }));
	return useWatch(folders?.home) ?? null;
}
