// A machine's port forwards in its Settings (a `MachineSettingsParts` part): each with its port, who opened it, whether
// it is public and its links, or why the machine can't forward now. Who sees and changes them is the port forward tools
// in effect at the place the Settings are seen from (their Read and Manage); without them, or on a machine whose kind
// carries no forwards (an SSH host), the part draws nothing. In a session's Settings it lists only what that session's
// agents opened.

import { idOf, type PersonId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Access,
	ErrorLine,
	inEffectOf,
	RowHeading,
	RowList,
	RowNote,
	useHeld,
	useMe,
	useMessages,
	useNames,
	useNarrowViewport,
	usePerson,
	useThing,
	useThings,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { type MachineSettingsPartProps, useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { memo, useMemo, useRef, useState } from "react";
import { type Forward, ForwardsOn, type Opened, type PortsId, PortsKind } from "./contract.ts";
import { ForwardDisclosure, ForwardSheet } from "./forward-sheet.tsx";
import { messages } from "./messages.ts";
import { ForwardPort } from "./open-sheet.tsx";
import { ForwardProblem } from "./problem.tsx";

/** Port forwards as Manage gives them. */
export type Managed = Access<typeof PortsKind.contract, "manage">;

/** The part: see the file's head. */
export function MachineForwardsPart(props: MachineSettingsPartProps) {
	const things = useThings(props.workspace, OF_PORTS);
	const place = useWorkspace(props.workspace, INFO);
	if (things.kind === "failed") return <Failed error={things.error} machine={props.machine} />;
	if (place.kind === "failed") return <Failed error={place.error} machine={props.machine} />;
	if (things.kind !== "ready" || place.kind !== "ready") return null;
	const row = inEffectOf(things.rows, PortsKind.name);
	const tools = row === undefined ? undefined : idOf(PortsKind, row);
	if (tools === undefined) return null;
	const session = place.held.data.info.kind === SessionWorkspace.name ? props.workspace : null;
	return <MachineForwards {...props} session={session} tools={tools} />;
}

/** The port forward tools a place lists. */
const OF_PORTS = { kind: PortsKind } as const;

/** What the part reads of a place or a person: its name and kind. */
const INFO = ["info"] as const;

/** `machine`'s forwards as `tools` let the reader see and change them, in a session's Settings only that `session`'s. */
function MachineForwards({
	workspace,
	machine,
	readOnly,
	session,
	tools,
}: MachineSettingsPartProps & { readonly session: WorkspaceId | null; readonly tools: PortsId }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const section = useRef<HTMLElement>(null);
	const [shown, setShown] = useState<Forward["forward"] | undefined>(undefined);
	const me = useMe();
	const held = useThing(PortsKind, workspace, tools, NO_READ);
	const machines = useMachines(workspace);
	const params = useMemo(() => ({ workspace, forwards: tools, machine }), [workspace, tools, machine]);
	const forwardsOn = useHeld(ForwardsOn, params, MACHINE);
	// The Session host becomes a drawer. Drop the sheet before it too becomes a drawer, even on a round trip.
	const inline = narrow && session !== null;
	if (inline && shown !== undefined) setShown(undefined);
	if (forwardsOn.kind === "loading" || forwardsOn.kind === "unavailable") return null;
	if (forwardsOn.kind === "failed") return <Failed error={forwardsOn.error} machine={machine} />;
	const { status, forwards: listed } = forwardsOn.held.data;
	if (status.kind === "none") return null;
	const listing = machines.kind === "ready" ? machines.rows.find((row) => row.machine === machine) : undefined;
	const name = listing?.name ?? "";
	// Opening, making public and closing are an owner's with Use on the machine, and nobody's where it is read only.
	const owner = !readOnly && me?.kind === "person" && me.owner && listing?.access === "use";
	const manage = owner && held.kind === "ready" ? held.held.can.manage : undefined;
	const rows = session === null ? listed.rows : listed.rows.filter((row) => openedBy(row.opened, session));
	const open = inline ? undefined : rows.find((row) => row.forward === shown);
	const create = manage !== undefined && status.kind === "ready" && session === null;
	return (
		<section data-ports-from={session === null ? "place" : "session"} data-ports-machine={machine} ref={section}>
			<RowHeading>{t("forwards")}</RowHeading>
			<RowNote>{session === null ? t("settingsNote") : t("sessionNote")}</RowNote>
			{status.kind === "unavailable" ? <ForwardProblem problem={status.problem} /> : null}
			{rows.length === 0 && status.kind === "ready" ? <RowNote>{t("noForwards")}</RowNote> : null}
			{inline ? (
				rows.map((row) => (
					<ForwardDisclosure key={row.forward} section={section} machine={machine} manage={manage} row={row} />
				))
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
					machine={machine}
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

/** Nothing of the tools' own is read here: their switches are their Settings'. */
const NO_READ = [] as const;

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
