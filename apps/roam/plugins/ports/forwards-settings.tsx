// The port forwards' Settings part (`ForwardsSettings`): the forwards of every machine the reader sees at the place,
// then the agents' port forward tools' switches under their own heading (`tool-switches.tsx`). A kind carrying no
// forwards (an SSH host) isn't shown. In a session's Settings it lists only what that session's agents opened. One
// column on a phone and a desktop alike.

import { Stack } from "@earendil-works/elanor-react";
import type { PersonId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Access,
	ErrorLine,
	type Hold,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useHeldEach,
	useMe,
	useMessages,
	useNames,
	useNarrowViewport,
	usePerson,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { memo, useMemo, useRef, useState } from "react";
import { type Forward, ForwardsOn, type Opened, type PortsKind } from "./contract.ts";
import { ForwardDisclosure, ForwardSheet } from "./forward-sheet.tsx";
import { messages } from "./messages.ts";
import { ForwardPort } from "./open-sheet.tsx";
import { ForwardProblem, setupReason } from "./problem.tsx";
import { ToolSwitches } from "./tool-switches.tsx";

/** Port forwards as Manage gives them. */
export type Managed = Access<typeof PortsKind.contract, "manage">;

/** The Settings part: see the file's head. */
export function ForwardsSettings({ workspace, thing, held, readOnly }: ThingSettingsProps<typeof PortsKind>) {
	const { t } = useMessages(messages);
	const me = useMe();
	const machines = useMachines(workspace);
	const place = useWorkspace(workspace, INFO);
	// Opening, making public and closing are an owner's, and nobody's where the part is read only.
	const manage = readOnly || me?.kind !== "person" || !me.owner ? undefined : held.can.manage;
	const devices = machines.kind === "ready" ? machines.rows : undefined;
	const params = useMemo(
		() => devices?.map(({ machine }) => ({ workspace, forwards: thing, machine })) ?? [],
		[devices, workspace, thing],
	);
	const holds = useHeldEach(ForwardsOn, params, MACHINE);
	if (machines.kind === "failed") return <ErrorLine text={machines.error} />;
	if (place.kind === "failed") return <ErrorLine text={place.error} />;
	if (devices === undefined || place.kind === "loading") return null;
	// A session's Settings lists what its agents opened; any other place every forward.
	const session = place.kind === "ready" && place.held.data.info.kind === SessionWorkspace.name ? workspace : null;
	const setup = holds.findIndex((hold) => {
		if (hold.kind !== "ready") return false;
		const { status } = hold.held.data;
		return status.kind === "unavailable" && setupReason(status.problem) !== undefined;
	});
	const none = holds.every(
		(hold) => hold.kind === "unavailable" || (hold.kind === "ready" && hold.held.data.status.kind === "none"),
	);
	return (
		<Stack align="stretch" gap="xxSmall" data-ports-settings={session === null ? "place" : "session"}>
			<RowNote>{session === null ? t("settingsNote") : t("sessionNote")}</RowNote>
			{none ? <RowNote data={{ "data-ports-unsupported": "" }}>{t("unsupported")}</RowNote> : null}
			{devices.map((row, index) => (
				<MachineForwards
					forwardsOn={holds[index]!}
					key={row.machine}
					link={index === setup}
					machine={row.machine}
					manage={row.access === "use" ? manage : undefined}
					name={row.name}
					session={session}
				/>
			))}
			<ToolSwitches held={held} readOnly={readOnly} />
		</Stack>
	);
}

/** What the part reads of a place or a person: its name and kind. */
const INFO = ["info"] as const;

/** One machine's forwards (only those `session`'s agents opened, when given): see the file's head. */
function MachineForwards({
	forwardsOn,
	link,
	machine,
	name,
	manage,
	session,
}: {
	readonly link: boolean;
	readonly forwardsOn: Hold<typeof ForwardsOn, typeof MACHINE>;
	readonly machine: MachineId;
	readonly name: string;
	readonly manage: Managed | undefined;
	readonly session: WorkspaceId | null;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const section = useRef<HTMLElement>(null);
	const [shown, setShown] = useState<Forward["forward"] | undefined>(undefined);
	// The Session host becomes a drawer. Drop the sheet before it too becomes a drawer, even on a round trip.
	const inline = narrow && session !== null;
	if (inline && shown !== undefined) setShown(undefined);
	if (forwardsOn.kind === "loading" || forwardsOn.kind === "unavailable") return null;
	if (forwardsOn.kind === "failed")
		return (
			<section data-ports-machine={machine}>
				<RowHeading>{name}</RowHeading>
				<ErrorLine text={forwardsOn.error} />
			</section>
		);
	const { status, forwards: listed } = forwardsOn.held.data;
	if (status.kind === "none") return null;
	const rows = session === null ? listed.rows : listed.rows.filter((row) => openedBy(row.opened, session));
	const open = inline ? undefined : rows.find((row) => row.forward === shown);
	const create = manage !== undefined && status.kind === "ready" && session === null;
	return (
		<section data-ports-machine={machine} ref={section}>
			<RowHeading>{name}</RowHeading>
			{status.kind === "unavailable" ? <ForwardProblem link={link} problem={status.problem} /> : null}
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

/** What a machine's section reads of its forwards: whether it can forward now, and the forwards. */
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
