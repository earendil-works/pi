// Where a session runs (`SessionLocation`, `/v1/web`; the line under a session's title in the coding app's header): its
// main conversation's location as the worker reported it, else the session's own (what new conversations get), read
// from the session's agent thing through the hold its composer has too (one reference per page, `useHeld`). Its words
// are the folder picker's (`location-words.tsx`): the folder as `~` or `~/…` below the machine's home once that home is
// known (holding `Folders` tells it; a full path until then, or for a reader the machine rule keeps out), and before it
// the machine's name ("slayer · ~/code/webshop"), on This device the folder alone; muted, one line, truncating. A press
// opens it whole, read only, in the picker's look (its title, a popover on a desktop, a sheet on a phone that Back
// closes first): the machine and the folder as settings rows, the full path under them. Nothing while it loads, for a
// session working nowhere, or a reader not let in on its agent thing.

import { Popover } from "@earendil-works/elanor-react";
import {
	AgentKind,
	type FolderPath,
	type Location,
	MAIN_CONVERSATION,
	type SessionId,
	ThisDevice,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	ComputerIcon,
	FolderIcon,
	HomeIcon,
	RowList,
	RowNote,
	SheetFrame,
	useHeld,
	useLive,
	useMachines,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
	useThings,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import picker from "./location-picker.module.css";
import { HOME, shortened, useHome } from "./location-words.tsx";
import { messages } from "./messages.ts";
import styles from "./session-location.module.css";

/** Where `session` runs (see the file's head). */
export function SessionLocationView({ session }: { readonly session: SessionId }) {
	const location = useSessionLocation(session);
	const machines = useMachines(session);
	const devices = useThings(session, { kind: ThisDevice });
	const home = useHome(session, location?.machine);
	if (location === null || location === undefined || machines === undefined || devices.kind !== "ready") return null;
	const machine = machines.find((row) => row.machine === location.machine)?.name ?? location.machine;
	// This device is where p4 runs: its folder alone says where.
	const here = devices.rows.some((row) => row.thing === location.machine);
	return <Line folder={location.folder} here={here} home={home} machine={machine} />;
}

/**
 * The session's agent thing's location: its main conversation's, else the session's own; `undefined` while loading,
 * `null` working nowhere. The session's own agent thing is its kind's last row living right here (rows come nearest
 * last); its hold names the conversations, which the composer's names too.
 */
function useSessionLocation(session: SessionId): Location | null | undefined {
	const listed = useThings(session, { kind: AgentKind });
	const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	const agent = useLive(
		useHeld(AgentKind.contract, nearest?.from === null ? { workspace: session, thing: nearest.thing } : undefined, {
			follow: ["conversations"],
		}),
	);
	const read = withTicks(agent, "read");
	const conversations = useWatch(read?.conversations);
	const own = useWatch(read?.location);
	const main = conversations?.rows.find((row) => row.conversation === MAIN_CONVERSATION);
	return main?.location ?? own;
}

/** The line, and its whole words on a press (see the file's head). */
function Line({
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
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const popup = usePopup();
	const words = shortened(folder, home);
	const trigger = (
		<button
			className={styles.line}
			data-sessions-where=""
			onClick={narrow ? () => sheet.open(SHEET) : undefined}
			type="button"
		>
			{here ? words : t("machineFolder", machine, words)}
		</button>
	);
	const whole = (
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
	);
	if (narrow || sheet.isOpen(SHEET))
		return (
			<>
				{trigger}
				{sheet.isOpen(SHEET) ? (
					<SheetFrame onClose={sheet.close} title={t("whereItRuns")}>
						<div className={picker.sheet} data-sessions-where-sheet="">
							{whole}
						</div>
					</SheetFrame>
				) : null}
			</>
		);
	return (
		<Popover.Root {...popup}>
			<Popover.Trigger render={trigger} />
			<Popover.Portal>
				<Popover.Positioner align="start" sideOffset={4}>
					<Popover.Popup aria-label={t("whereItRuns")} className={picker.popup} data-sessions-where-popup="">
						{whole}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The location's sheet on a phone. */
const SHEET = "session-location";
