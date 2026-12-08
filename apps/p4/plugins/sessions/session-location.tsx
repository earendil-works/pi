// Where a session runs (`SessionLocation`, `/v1/web`; the line under a session's title in the coding app's header): its
// main conversation's chosen location (its own, else the session's: what a move set, by anyone, the agent's own tool
// included), live, read from the session's agent thing through the hold its composer has too (one reference per page,
// `useHeld`, the same follow list). Its words are the folder picker's (`location-words.tsx`): the folder as `~` or
// `~/…` below the machine's home once that home is known (`Files`' `home`, `useHome`; a full path until then, or for
// a reader the machine rule keeps out), and before it the machine's name ("slayer · ~/code/webshop"), on This device the
// folder alone; one line, truncating. With Configure on the agent thing it is the folder picker (`look: "line"`): a
// pick moves the session's default and its main conversation (`moveLocation`, the server's checks; a person's recent
// folder), from the next turn, so while a turn under way still works elsewhere (the main conversation busy, its
// reported location another), a muted "from the next turn" follows it; a refused move says why under it. Without
// Configure a press opens it whole, read only, in the picker's look (its title, a popover on a desktop, a sheet on a
// phone that Back closes first): the machine and the folder as settings rows, the full path under them. Nothing while
// it loads, for a session working nowhere, or a reader not let in on its agent thing.

import { Popover, Text } from "@earendil-works/elanor-react";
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
	useAction,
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
import { LocationPicker } from "./contract.web.ts";
import picker from "./location-picker.module.css";
import { HOME, shortened, useHome } from "./location-words.tsx";
import { messages } from "./messages.ts";
import styles from "./session-location.module.css";

/** Where `session` runs (see the file's head). */
export function SessionLocationView({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const where = useSessionLocation(session);
	const machines = useMachines(session);
	const devices = useThings(session, { kind: ThisDevice });
	const home = useHome(session, where?.chosen?.machine);
	const action = useAction();
	if (where === undefined || where.chosen === null || machines === undefined || devices.kind !== "ready") return null;
	const { chosen, configure, running } = where;
	if (configure !== undefined) {
		const move = (location: Location) =>
			action.run(async (ctx) => {
				// As the move dialog's folder option: the session's default (new conversations) and its main conversation.
				await configure.moveLocation({ location }, ctx);
				await configure.moveLocation({ conversation: MAIN_CONVERSATION, location }, ctx);
			});
		// A turn under way keeps where it started: the chosen place applies from the next.
		const later = running !== undefined && !sameLocation(running, chosen);
		return (
			<div className={styles.picked}>
				<span className={styles.where}>
					<LocationPicker look="line" onChange={move} value={chosen} workspace={session} />
					{later ? (
						<span className={styles.later} data-sessions-where-later="">
							{t("fromNextTurn")}
						</span>
					) : null}
				</span>
				{action.error === undefined ? null : (
					<Text className={styles.refused} role="alert">
						{action.error}
					</Text>
				)}
			</div>
		);
	}
	const machine = machines.find((row) => row.machine === chosen.machine)?.name ?? chosen.machine;
	// This device is where p4 runs: its folder alone says where.
	const here = devices.rows.some((row) => row.thing === chosen.machine);
	return <Line folder={chosen.folder} here={here} home={home} machine={machine} />;
}

/**
 * Where the session's main conversation works (`undefined` while loading): `chosen`, its chosen location (its own,
 * else the session's; `null`: nowhere), `running`, where its turn under way works (the worker's report, while it is
 * busy; `undefined` otherwise), and `configure`, the agent thing narrowed to Configure (`undefined`: no Configure). The
 * session's own agent thing is its kind's last row living right here (rows come nearest last); its hold names the
 * choices and the conversations, as the composer's does.
 */
function useSessionLocation(session: SessionId) {
	const listed = useThings(session, { kind: AgentKind });
	const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	const agent = useLive(
		useHeld(AgentKind.contract, nearest?.from === null ? { workspace: session, thing: nearest.thing } : undefined, {
			follow: ["settings", "conversations"],
		}),
	);
	const read = withTicks(agent, "read");
	const settings = useWatch(read?.settings);
	const conversations = useWatch(read?.conversations);
	const own = useWatch(read?.location);
	if (read === undefined || settings === undefined || conversations === undefined || own === undefined)
		return undefined;
	const main = conversations.rows.find((row) => row.conversation === MAIN_CONVERSATION);
	const chosen = settings.rows.find((row) => row.conversation === MAIN_CONVERSATION)?.location ?? own;
	return {
		chosen,
		running: main?.run.kind === "busy" ? (main.location ?? undefined) : undefined,
		configure: withTicks(agent, "configure"),
	};
}

/** Whether two locations are the same folder on the same machine. */
function sameLocation(a: Location, b: Location): boolean {
	return a.machine === b.machine && a.folder === b.folder;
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
