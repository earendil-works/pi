// Where a session runs (`SessionLocation`, `/v1/web`; the line by a session's title in the coding app's header): its
// main conversation's chosen location (its own, else the session's: what a move set, by anyone, the agent's own tool
// included), or with `conversation` a subagent's (its own, else the main conversation's, which it follows), live, read from the session's agent thing through the hold its composer has too (one reference per page,
// `useHeld`, the same read). Its words are the folder picker's (`location-words.tsx`): the folder as `~` or
// `~/…` below the machine's home once that home is known (`Files`' `home`, `useHome`; a full path until then, or for
// a reader the machine rule keeps out), and before it the machine's name ("slayer · ~/code/webshop"), on This device the
// folder alone; one line, truncating. With Configure on the agent thing it is the folder picker (`look: "line"`): a
// pick moves the session's default and its main conversation (`moveLocation`, the server's checks; a person's recent
// folder), a subagent's conversation alone, from the next run, so while a run under way still works elsewhere (the main conversation busy, its
// reported location another), a muted "from the next run" follows it; a refused move says why under it. Without
// Configure a press opens it whole, read only, in the one picker frame (`PickerShell`: its title, a popover on a
// desktop, a sheet on a phone that Back closes first): the machine and the folder as settings rows, the full path
// under them. Nothing while it loads, for a session working nowhere, or a reader not let in on its agent thing.

import type { FolderPath, SessionId } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
import {
	ComputerIcon,
	ErrorLine,
	FolderIcon,
	HomeIcon,
	PickerShell,
	RowList,
	RowNote,
	useAction,
	useMessages,
	useThings,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { memo, useMemo } from "react";
import { LocationPicker } from "./contract.web.ts";
import { useConversationLocation } from "./conversation-location.ts";
import { HOME, shortened, useHome } from "./location-words.tsx";
import { messages } from "./messages.ts";
import { moveWork } from "./move-work.ts";
import { useSessionAgent } from "./session-agent.ts";
import styles from "./session-location.module.css";

const NO_READ = [] as const;

/** Where `session`'s main conversation runs, or its `conversation`'s (see the file's head). */
export function SessionLocationView({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation?: ConversationKey | undefined;
}) {
	const where = useConversationLocation(session, conversation);
	// Configure's, and the calls' resource: no member read (the location is `useConversationLocation`'s).
	const agent = useSessionAgent(session, NO_READ);
	const held = agent.kind === "ready" ? agent.held : undefined;
	const configure = held?.can.configure;
	const machines = useMachines(session);
	const devices = useThings(session, { kind: ThisDevice });
	const home = useHome(session, where?.chosen?.machine);
	const action = useAction(held);
	const { run } = action;
	const key = where?.key;
	// As the move dialog's folder option: the main conversation's moves the session's default (new conversations) with
	// it; a subagent's moves alone. A refusal shows under it (`action.error`). One function while Configure, the
	// conversation and the action stay, so the memo picker renders not at another conversation's activity.
	const move = useMemo(
		() =>
			configure === undefined || key === undefined
				? undefined
				: (location: Location) => void run((ctx) => moveWork(configure, key, location, ctx)),
		[configure, key, run],
	);
	if (where === undefined || where.chosen === null || machines === undefined || devices.kind !== "ready") return null;
	const { chosen, running } = where;
	if (move !== undefined) {
		// A run under way keeps where it started: the chosen place applies from the next.
		const later = running !== undefined && !sameLocation(running, chosen);
		return <Movable error={action.error} later={later} move={move} session={session} value={chosen} />;
	}
	const machine = machines.find((row) => row.machine === chosen.machine)?.name ?? chosen.machine;
	// This device is where p4 runs: its folder alone says where.
	const here = devices.rows.some((row) => row.thing === chosen.machine);
	return <Line folder={chosen.folder} here={here} home={home} machine={machine} />;
}

/**
 * The folder picker over `value` with Configure, "from the next run" after it while a run under way works elsewhere
 * (`later`), a refused move's words under it. A memo: it renders only when what it shows changes.
 */
const Movable = memo(function Movable({
	session,
	value,
	later,
	move,
	error,
}: {
	readonly session: SessionId;
	readonly value: Location;
	readonly later: boolean;
	readonly move: (location: Location) => void;
	readonly error: string | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.picked}>
			<span className={styles.where}>
				<LocationPicker look="line" onChange={move} value={value} workspace={session} />
				{later ? (
					<span className={styles.later} data-sessions-where-later="">
						{t("fromNextRun")}
					</span>
				) : null}
			</span>
			<ErrorLine text={error} />
		</div>
	);
});

/** Whether two locations are the same folder on the same machine. */
function sameLocation(a: Location, b: Location): boolean {
	return a.machine === b.machine && a.folder === b.folder;
}

/** The line, and its whole words on a press (see the file's head). A memo, as `Movable`. */
const Line = memo(function Line({
	machine,
	folder,
	home,
	here,
}: {
	readonly machine: string;
	readonly folder: string;
	readonly home: FolderPath | null;
	readonly here: boolean;
}) {
	const { t } = useMessages(messages);
	const words = shortened(folder, home);
	return (
		<PickerShell
			data={{ "data-sessions-where-popup": "" }}
			title={t("whereItRuns")}
			trigger={
				<button className={styles.line} data-sessions-where="" type="button">
					{here ? words : t("machineFolder", machine, words)}
				</button>
			}
		>
			{() => (
				<>
					<RowList>
						<ValueRow Icon={ComputerIcon} label={t("machineHeading")} value={machine} />
						<ValueRow Icon={words === HOME ? HomeIcon : FolderIcon} label={t("folderRow")} value={words} />
					</RowList>
					<RowNote>
						<span className={styles.folder} data-sessions-where-folder="">
							{folder}
						</span>
					</RowNote>
				</>
			)}
		</PickerShell>
	);
});
