// The way back to where a session's place works: its nearest session defaults' folder, offered first on the location
// page that moves a session's conversation (the header's folder picker, the composer's icon, Change location… in the
// command menu), as the start screen offers its project's own folder. A scratch folder is no folder a running session
// can move into: none is offered then.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { type CommandResult, useNames, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import type { LocationPreset } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { useNearestDefaults } from "./nearest-defaults.ts";

/** What the preset reads of the defaults' place: its name, the group's title. */
const INFO = ["info"] as const;

/**
 * The preset of `session`'s location pickers (see the file's head): its nearest defaults' folder, titled by the place
 * they live at, a pick moving there through `move` (none: the reader can't move it); none while they load, without a
 * folder, or none to read.
 */
export function useSessionPreset(
	session: SessionId,
	move: ((location: Location) => CommandResult) | undefined,
): LocationPreset | undefined {
	const nearest = useNearestDefaults(session);
	const names = useNames();
	const ready = nearest.kind === "ready" ? nearest : undefined;
	const place = useWorkspace(ready?.home, INFO);
	const info = place.kind === "ready" ? place.held.data.info : undefined;
	const choice = ready?.defaults?.location;
	return useMemo(() => {
		if (
			move === undefined ||
			info === undefined ||
			choice === undefined ||
			choice === null ||
			choice.kind !== "folder"
		)
			return undefined;
		const { location } = choice;
		return {
			title: messages.message("placeFolder", names.place(info.kind, info.name)),
			value: choice,
			onPick: () => move(location),
		};
	}, [info, choice, names, move]);
}
