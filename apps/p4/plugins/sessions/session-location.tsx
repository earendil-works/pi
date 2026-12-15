// Where a session runs (`SessionLocation`, `/v1/web`): the line by a session's title in the coding app's header.
// Read from the session's agent thing through the hold its composer has too (one reference per page, the same read).
// With Configure it is the folder picker: a pick applies from the next run, so while a run under way still works
// elsewhere, a muted "from the next run" follows it. Without Configure a press opens it read only.

import type { SessionId } from "@earendil-works/p4/v1";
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
import { HOME, type Home, shortened, useHome } from "./location-words.tsx";
import { messages } from "./messages.ts";
import { type SessionAgent, useSessionAgent } from "./session-agent.ts";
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
	// Configure's, which the moves are calls of: no member read (the location is `useConversationLocation`'s).
	const agent = useSessionAgent(session, NO_READ);
	const configure = agent.kind === "ready" ? agent.held.can.configure : undefined;
	if (where.kind === "failed") return <ErrorLine text={where.error} />;
	if (where.kind !== "ready" || where.chosen === null) return null;
	const { key, chosen, running } = where;
	if (configure !== undefined) {
		// A run under way keeps where it started (`null`: nowhere): the chosen place applies from the next.
		const later = running !== undefined && (running === null || !sameLocation(running, chosen));
		// Keyed by its conversation: a move's pending state and refusal belong to the conversation it moved, never the next.
		return (
			<Movable configure={configure} conversation={key} key={key} later={later} session={session} value={chosen} />
		);
	}
	return <ReadOnly session={session} value={chosen} />;
}

/**
 * The folder picker over `value` with Configure, "from the next run" after it while a run under way works elsewhere
 * (`later`), a refused move's words under it. A memo: it renders only when what it shows changes.
 */
const Movable = memo(function Movable({
	session,
	configure,
	conversation,
	value,
	later,
}: {
	readonly session: SessionId;
	readonly configure: NonNullable<SessionAgent["can"]["configure"]>;
	readonly conversation: ConversationKey;
	readonly value: Location;
	readonly later: boolean;
}) {
	const { t } = useMessages(messages);
	const { overlap, error } = useAction(configure);
	// As the move dialog's folder option: the main conversation's moves the session's default (new conversations) with
	// it; a subagent's moves alone. A pick while the one before is out goes too (the latest wins). One function while
	// Configure, the conversation and the action stay.
	const move = useMemo(
		() => (location: Location) => void overlap((ctx) => configure.moveLocation({ conversation, location }, ctx)),
		[configure, conversation, overlap],
	);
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

/** The line without Configure: the machine's name (This device's folder alone) and the folder, a press opening them. */
function ReadOnly({ session, value }: { readonly session: SessionId; readonly value: Location }) {
	const machinesHold = useMachines(session);
	const machines = machinesHold.kind === "ready" ? machinesHold.rows : undefined;
	const devices = useThings(session, { kind: ThisDevice });
	const home = useHome(session, value.machine);
	if (machines === undefined || devices.kind !== "ready") return null;
	const machine = machines.find((row) => row.machine === value.machine)?.name ?? value.machine;
	// This device is where p4 runs: its folder alone says where.
	const here = devices.rows.some((row) => row.thing === value.machine);
	return <Line folder={value.folder} here={here} home={home} machine={machine} />;
}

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
	readonly home: Home;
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
