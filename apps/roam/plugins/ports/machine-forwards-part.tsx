// A machine's port forwards in its Settings (a `MachineSettingsParts` part): each with its port, who opened it, whether
// it is public and its links, or why the machine can't forward now. Whoever sees the machine sees them, whatever tools
// the agents have at the place; an owner opens, makes public and closes them. On a machine whose kind carries no
// forwards (an SSH host) the part draws nothing. In a session's Settings a machine from above lists only what that
// session's agents opened; one that lives in the session lists every forward, since no other page shows them.

import type { PersonId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	type Owned,
	type PlainAccess,
	RowHeading,
	RowList,
	RowNote,
	useHeld,
	useMe,
	useMessages,
	useNames,
	useNarrowViewport,
	usePerson,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { type MachineSettingsPartProps, useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { memo, useMemo, useRef, useState } from "react";
import { type Forward, ForwardsOn, type Opened } from "./contract.ts";
import { ForwardDisclosure, ForwardSheet } from "./forward-sheet.tsx";
import { messages } from "./messages.ts";
import { ForwardPort } from "./open-sheet.tsx";
import { ForwardProblem } from "./problem.tsx";

/** What an owner does with a machine's forwards. */
export type Managed = Pick<PlainAccess<typeof ForwardsOn>, "open" | "setPublic" | "close"> & Owned;

/** The part: see the file's head. */
export function MachineForwardsPart(props: MachineSettingsPartProps) {
	const place = useWorkspace(props.workspace, INFO);
	if (place.kind === "failed") return <Failed error={place.error} machine={props.machine} />;
	if (place.kind !== "ready") return null;
	const session = place.held.data.info.kind === SessionWorkspace.name ? props.workspace : null;
	return <MachineForwards {...props} session={session} />;
}

/** What the part reads of a place or a person: its name and kind. */
const INFO = ["info"] as const;

/** `machine`'s forwards, in the Settings of session `session` only those its agents opened (see the file's head). */
function MachineForwards({
	workspace,
	machine,
	readOnly,
	session,
}: MachineSettingsPartProps & { readonly session: WorkspaceId | null }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const section = useRef<HTMLElement>(null);
	const [shown, setShown] = useState<Forward["forward"] | undefined>(undefined);
	const me = useMe();
	const machines = useMachines(workspace);
	const params = useMemo(() => ({ workspace, machine }), [workspace, machine]);
	const forwardsOn = useHeld(ForwardsOn, params, MACHINE);
	// The Session host becomes a drawer. Drop the sheet before it too becomes a drawer, even on a round trip.
	const inline = narrow && session !== null;
	if (inline && shown !== undefined) setShown(undefined);
	if (forwardsOn.kind === "loading" || forwardsOn.kind === "unavailable") return null;
	if (forwardsOn.kind === "failed") return <Failed error={forwardsOn.error} machine={machine} />;
	const { status, forwards: listed } = forwardsOn.held.data;
	if (status.kind === "none") return null;
	const name = machines.kind === "ready" ? (machines.rows.find((row) => row.machine === machine)?.name ?? "") : "";
	// Opening, making public and closing are an owner's (who has Use on every machine they see), and nobody's where it is
	// read only.
	const owner = !readOnly && me?.kind === "person" && me.owner;
	const manage = owner ? forwardsOn.held.plain : undefined;
	const only = readOnly ? session : null;
	const rows = only === null ? listed.rows : listed.rows.filter((row) => openedBy(row.opened, only));
	const open = inline ? undefined : rows.find((row) => row.forward === shown);
	const create = manage !== undefined && status.kind === "ready" && session === null;
	return (
		<section data-ports-from={session === null ? "place" : "session"} data-ports-machine={machine} ref={section}>
			<RowHeading>{t("forwards")}</RowHeading>
			<RowNote>{only === null ? t("settingsNote") : t("sessionNote")}</RowNote>
			{status.kind === "unavailable" ? <ForwardProblem problem={status.problem} /> : null}
			{rows.length === 0 && status.kind === "ready" ? <RowNote>{t("noForwards")}</RowNote> : null}
			{inline ? (
				rows.map((row) => <ForwardDisclosure key={row.forward} section={section} manage={manage} row={row} />)
			) : rows.length > 0 || create ? (
				<RowList>
					{rows.map((row) => (
						<ForwardRow key={row.forward} onChoose={setShown} row={row} />
					))}
					{create ? <ForwardPort machine={machine} manage={manage} name={name} /> : null}
				</RowList>
			) : null}
			{open === undefined ? null : (
				<ForwardSheet
					section={section}
					name={name}
					manage={manage}
					onClose={() => setShown(undefined)}
					row={open}
				/>
			)}
		</section>
	);
}

/** The part when what it shows can't be read: its heading and why. */
function Failed({ error, machine }: { readonly error: string; readonly machine: MachineId }) {
	const { t } = useMessages(messages);
	return (
		<section data-ports-machine={machine}>
			<RowHeading>{t("forwards")}</RowHeading>
			<ErrorLine text={error} />
		</section>
	);
}

/** What the part reads of the machine's forwards: whether it can forward now, and the forwards. */
const MACHINE = ["status", "forwards"] as const;

/** Whether `opened` is by `session`'s agents. */
function openedBy(opened: Opened | null, session: WorkspaceId): boolean {
	return opened?.kind === "agent" && opened.session === session;
}

/** A forward's row: see the file's head. `onChoose` opens its sheet. */
const ForwardRow = memo(function ForwardRow({
	row,
	onChoose,
}: {
	readonly row: Forward;
	readonly onChoose: (forward: Forward["forward"]) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<ValueRow
			data={{ "data-ports-forward": row.forward, "data-ports-public": row.public ? "" : undefined }}
			label={row.name === "" ? t("portOf", row.port) : row.name}
			description={
				<>
					{row.name === "" ? null : `${t("portOf", row.port)} · `}
					<OpenedBy opened={row.opened} />
				</>
			}
			onChoose={() => onChoose(row.forward)}
			value={row.public ? t("publicShort") : ""}
		/>
	);
});

/** How a forward was opened, in words: by a person, by a session's agents, or not by this Pi. */
export function OpenedBy({ opened }: { readonly opened: Opened | null }) {
	const { t } = useMessages(messages);
	if (opened === null) return <>{t("openedElsewhere")}</>;
	return opened.kind === "person" ? (
		<OpenedByPerson person={opened.person} />
	) : (
		<OpenedByAgents session={opened.session} />
	);
}

/** "Opened by" a person's name as the reader may see it (themselves, an owner); "by someone" where they can't. */
function OpenedByPerson({ person }: { readonly person: PersonId }) {
	const { t } = useMessages(messages);
	const held = usePerson(person, INFO);
	return <>{held.kind === "ready" ? t("openedByPerson", held.held.data.info.name) : t("openedBySomeone")}</>;
}

/** "Opened by the agents of" a session's name as the reader may see it; "a session" where they can't. */
function OpenedByAgents({ session }: { readonly session: WorkspaceId }) {
	const { t } = useMessages(messages);
	const names = useNames();
	const held = useWorkspace(session, INFO);
	if (held.kind !== "ready") return <>{t("openedByAgents", t("aSession"))}</>;
	const { info } = held.held.data;
	return <>{t("openedByAgents", names.place(info.kind, info.name))}</>;
}
