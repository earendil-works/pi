// A location in plain words (the folder picker's trigger, a read-only row, the choices' recent folders): the machine
// and the folder, the folder as `~/…` below the machine's home once that home is known (asked once per held `Files`
// reference: the files plugin's server object, as the person holds it, reaches the machine and answers its home).

import { BACKGROUND_CONTEXT, type FolderPath, type Reference, type WorkspaceId } from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import { useHeld, useLive, useMessages, useMessageText, useThings } from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { useEffect, useState } from "react";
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

/**
 * Machine `machine`'s home once reached (`Files { workspace, machine }`'s `home`, asked once per live reference);
 * none for none, while it is asked, or when it can't be answered (the words then show full paths).
 */
export function useHome(workspace: WorkspaceId, machine: MachineId | undefined): FolderPath | null {
	const files = useLive(useHeld(Files, machine === undefined ? undefined : { workspace, machine }));
	const [known, setKnown] = useState<{ readonly of: Reference<typeof Files>; readonly home: FolderPath }>();
	useEffect(() => {
		if (files === undefined) return;
		let shown = true;
		homeOf(files).then(
			(home) => {
				if (shown) setKnown({ of: files, home });
			},
			// Unknown stays unknown: the words show the full path.
			() => {},
		);
		return () => {
			shown = false;
		};
	}, [files]);
	return known !== undefined && known.of === files ? known.home : null;
}

/** Each reference's `home` answer, shared by every caller on the page (a reference is one per page, `useHeld`). */
const homes = new WeakMap<Reference<typeof Files>, Promise<FolderPath>>();

/** `files`' home, asked at its first caller; one that failed is asked again by the next. */
function homeOf(files: Reference<typeof Files>): Promise<FolderPath> {
	const asked = homes.get(files);
	if (asked !== undefined) return asked;
	const answer = files.home({}, BACKGROUND_CONTEXT);
	homes.set(files, answer);
	answer.catch(() => homes.delete(files));
	return answer;
}
