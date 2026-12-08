// Where a session runs (`SessionLocation`, `/v1/web`; the line under a session's title in the coding app's header): its
// main conversation's location as the worker reported it, else the session's own (what new conversations get), read
// from the session's agent thing through the hold its composer has too (one reference per page, `useHeld`). Its words:
// the machine's name and the folder ("slayer · /home/me/code/webshop"), on This device the folder alone; muted, one
// line, truncating. A press opens it whole, read only: the machine and the full folder, in a popover on a desktop, a
// sheet on a phone (Back closes it first). Nothing while it loads, for a session working nowhere, or a reader not let in
// on its agent thing. Folders show as stored (a full path) until the machine's home folder is known on the page.

import { KeyValue, Popover } from "@earendil-works/elanor-react";
import {
	AgentKind,
	type Location,
	MAIN_CONVERSATION,
	type SessionId,
	ThisDevice,
	withTicks,
} from "@earendil-works/p4/v1";
import {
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
} from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import styles from "./session-location.module.css";

/** Where `session` runs (see the file's head). */
export function SessionLocationView({ session }: { readonly session: SessionId }) {
	const location = useSessionLocation(session);
	const machines = useMachines(session);
	const devices = useThings(session, { kind: ThisDevice });
	if (location === null || location === undefined || machines === undefined || devices.kind !== "ready") return null;
	const machine = machines.find((row) => row.machine === location.machine)?.name ?? location.machine;
	// This device is where p4 runs: its folder alone says where.
	const here = devices.rows.some((row) => row.thing === location.machine);
	return <Line folder={location.folder} here={here} machine={machine} />;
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
	here,
}: {
	readonly machine: string;
	readonly folder: string;
	readonly here: boolean;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const popup = usePopup();
	const trigger = (
		<button
			className={styles.line}
			data-sessions-location=""
			onClick={narrow ? () => sheet.open(SHEET) : undefined}
			type="button"
		>
			{here ? folder : t("folderOn", machine, folder)}
		</button>
	);
	const whole = (
		<KeyValue.Grid className={styles.whole}>
			<KeyValue.Key>{t("machine")}</KeyValue.Key>
			<KeyValue.Value>{machine}</KeyValue.Value>
			<KeyValue.Key>{t("folder")}</KeyValue.Key>
			<KeyValue.Value className={styles.folder}>{folder}</KeyValue.Value>
		</KeyValue.Grid>
	);
	if (narrow || sheet.isOpen(SHEET))
		return (
			<>
				{trigger}
				{sheet.isOpen(SHEET) ? (
					<SheetFrame onClose={sheet.close} title={t("whereItRuns")}>
						<div data-sessions-location-sheet="">{whole}</div>
					</SheetFrame>
				) : null}
			</>
		);
	return (
		<Popover.Root {...popup}>
			<Popover.Trigger render={trigger} />
			<Popover.Portal>
				<Popover.Positioner align="start" sideOffset={4}>
					<Popover.Popup className={styles.popup} data-sessions-location-popup="">
						<Popover.Title className={styles.title}>{t("whereItRuns")}</Popover.Title>
						{whole}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The location's sheet on a phone. */
const SHEET = "session-location";
