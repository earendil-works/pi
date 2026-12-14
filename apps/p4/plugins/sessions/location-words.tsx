// A location in plain words (the folder picker's trigger, a read-only row, the choices' recent folders): the machine
// and the folder, the folder as `~/…` below the machine's home once that home is known (asked once per held `Files`
// object: the files plugin's server object, as the person holds it, reaches the machine and answers its home; a home
// that can't be had leaves full paths, and says so where a choice depends on it).

import { BACKGROUND_CONTEXT, type FolderPath, type WorkspaceId } from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import {
	type PlainAccess,
	useErrorText,
	useHeld,
	useMessages,
	useMessageText,
	useThings,
} from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { useEffect, useMemo, useState } from "react";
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
	const text = useMessageText();
	// `empty`'s words need nothing held.
	if (value === null && empty !== undefined) return <>{text(empty)}</>;
	return <Words look={look} value={value} workspace={workspace} />;
}

/** The machine and the folder (see `LocationWords`), read from the machines, This device and the machine's home. */
function Words({ workspace, value, look }: Pick<LocationPickerProps, "workspace" | "value" | "look">) {
	const { t } = useMessages(messages);
	const machines = useMachines(workspace);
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
	// This device is where p4 runs: on a header's line its folder alone says where.
	const here = value === null || (devices.kind === "ready" && devices.rows.some((row) => row.thing === value.machine));
	return <>{look === "line" && here ? folder : t("machineFolder", machine, folder)}</>;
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
	if (home.kind !== "known") return folder;
	if (folder === home.home) return HOME;
	return folder.startsWith(`${home.home}/`) ? `${HOME}${folder.slice(home.home.length)}` : folder;
}

/**
 * Machine `machine`'s home (`Files { workspace, machine }`'s `home`, asked once per held object): asking for none and
 * while it is asked; failed when the hold or the answer failed, or the reader is kept out (the words then show full
 * paths, the choices say so).
 */
export function useHome(workspace: WorkspaceId, machine: MachineId | undefined): Home {
	const hold = useHeld(Files, machine === undefined ? undefined : { workspace, machine }, NO_READ);
	// The reference's own method: one function per held object.
	const ask = hold.kind === "ready" ? hold.held.plain.home : undefined;
	const errorText = useErrorText();
	const [answered, setAnswered] = useState<{ readonly of: HomeOf; readonly home: Home }>();
	useEffect(() => {
		if (ask === undefined) return;
		let shown = true;
		homeOf(ask).then(
			(home) => {
				if (shown) setAnswered({ of: ask, home: { kind: "known", home } });
			},
			(error: unknown) => {
				if (shown) setAnswered({ of: ask, home: { kind: "failed", error: errorText(error) } });
			},
		);
		return () => {
			shown = false;
		};
	}, [ask, errorText]);
	const refused = hold.kind === "failed" ? hold.error : hold.kind === "unavailable" ? hold.why : undefined;
	return useMemo((): Home => {
		if (hold.kind === "failed" || hold.kind === "unavailable") return { kind: "failed", error: refused };
		return answered !== undefined && answered.of === ask ? answered.home : ASKING;
	}, [hold.kind, refused, answered, ask]);
}

const ASKING = { kind: "asking" } as const;

/** A held `Files` object's `home`. */
type HomeOf = PlainAccess<typeof Files>["home"];

const NO_READ = [] as const;

/** Each held object's `home` answer, shared by every caller on the page (an object is held once per page, `useHeld`). */
const homes = new WeakMap<HomeOf, Promise<FolderPath>>();

/** What `home` answers, asked at its first caller; one that failed is asked again by the next. */
function homeOf(home: HomeOf): Promise<FolderPath> {
	const asked = homes.get(home);
	if (asked !== undefined) return asked;
	const answer = home({}, BACKGROUND_CONTEXT);
	homes.set(home, answer);
	answer.catch(() => homes.delete(home));
	return answer;
}
