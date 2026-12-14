// The port forwards' Settings part (`ForwardsSettings`): the forwards of every machine the reader sees at the place
// that can forward (`useMachines`, each machine's forwards live through `ForwardsOn`), a section per machine headed by
// its name. A forward's row: its name (else its port), its port and how it was opened (a person, a session's agents,
// or not by this Pi), "Public" at its end while anyone may open it; pressed, its sheet (`forward-sheet.tsx`). A
// machine that can't forward now says why (signed out, remote access off, offline), its forwards still listed; one
// whose forwards can't be read keeps its heading and says why; a kind carrying no forwards (an SSH host) isn't shown.
// A failed read of the machines or of the place says why in place of the part. In a session's Settings it lists only what that session's agents
// opened. An owner gets "Forward a port" on a machine that can forward (`open-sheet.tsx`); read only (shown from above)
// nothing to press. One column on a phone and a desktop alike.

import type { PersonId, WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	type Access,
	ActionRow,
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useHeld,
	useMe,
	useMessages,
	useMessageText,
	useNames,
	usePerson,
	useSheet,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { memo, useState } from "react";
import { type Forward, ForwardsOn, type Opened, type PortsId, type PortsKind } from "./contract.ts";
import { ForwardSheet } from "./forward-sheet.tsx";
import { messages } from "./messages.ts";
import { OpenSheet } from "./open-sheet.tsx";
import styles from "./ports.module.css";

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
	if (machines.kind === "failed") return <ErrorLine text={machines.error} />;
	if (place.kind === "failed") return <ErrorLine text={place.error} />;
	if (machines.kind !== "ready" || place.kind === "loading") return null;
	// A session's Settings lists what its agents opened; any other place (or one the reader can't read) every forward.
	const session = place.kind === "ready" && place.held.data.info.kind === SessionWorkspace.name ? workspace : null;
	return (
		<div className={styles.part} data-ports-settings={session === null ? "place" : "session"}>
			<RowNote>{session === null ? t("settingsNote") : t("sessionNote")}</RowNote>
			{machines.rows.map((row) => (
				<MachineForwards
					forwards={thing}
					key={row.machine}
					machine={row.machine}
					manage={manage}
					name={row.name}
					session={session}
					workspace={workspace}
				/>
			))}
		</div>
	);
}

/** What the part reads of a place or a person: its name and kind. */
const INFO = ["info"] as const;

/** One machine's forwards (only those `session`'s agents opened, when given): see the file's head. */
function MachineForwards({
	workspace,
	forwards,
	machine,
	name,
	manage,
	session,
}: {
	readonly workspace: WorkspaceId;
	readonly forwards: PortsId;
	readonly machine: MachineId;
	readonly name: string;
	readonly manage: Managed | undefined;
	readonly session: WorkspaceId | null;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const sheet = useSheet();
	const [shown, setShown] = useState<Forward["forward"] | undefined>(undefined);
	const forwardsOn = useHeld(ForwardsOn, { workspace, forwards, machine }, MACHINE);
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
	const open = rows.find((row) => row.forward === shown);
	return (
		<section data-ports-machine={machine}>
			<RowHeading>{name}</RowHeading>
			{status.kind === "unavailable" ? (
				<RowNote data={{ "data-ports-unavailable": status.problem.message.key }}>
					{text(status.problem.message)}
				</RowNote>
			) : null}
			<RowList>
				{rows.map((row) => (
					<ForwardRow key={row.forward} onChoose={setShown} row={row} />
				))}
				{manage !== undefined && status.kind === "ready" && session === null ? (
					<ActionRow
						data={{ ...PANE_OPENS, "data-ports-forward-port": machine }}
						label={t("forwardPort")}
						onChoose={() => sheet.open(OPEN)}
					/>
				) : null}
			</RowList>
			{rows.length === 0 ? <RowNote>{t("noForwards")}</RowNote> : null}
			{open === undefined ? null : (
				<ForwardSheet machine={machine} manage={manage} onClose={() => setShown(undefined)} row={open} />
			)}
			{manage !== undefined && sheet.isOpen(OPEN) ? (
				<OpenSheet machine={machine} manage={manage} onClose={sheet.close} />
			) : null}
		</section>
	);
}

/** What a machine's section reads of its forwards: whether it can forward now, and the forwards. */
const MACHINE = ["status", "forwards"] as const;

/** The sheet forwarding a port. */
const OPEN = "open";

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
			data={{ ...PANE_OPENS, "data-ports-forward": row.forward, "data-ports-public": row.public ? "" : undefined }}
			label={
				<span className={styles.lines}>
					<span>{row.name === "" ? t("portOf", row.port) : row.name}</span>
					<span className={styles.line}>
						{t("portOf", row.port)} · <OpenedBy opened={row.opened} />
					</span>
				</span>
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
	if (opened.kind === "person") {
		return (
			<>
				{t("openedByPerson")} <PersonLabel person={opened.person} />
			</>
		);
	}
	return (
		<>
			{t("openedByAgents")} <SessionName session={opened.session} />
		</>
	);
}

/** A person's name as the reader may see it (themselves, an owner); "someone" where they can't. */
function PersonLabel({ person }: { readonly person: PersonId }) {
	const { t } = useMessages(messages);
	const held = usePerson(person, INFO);
	return <>{held.kind === "ready" ? held.held.data.info.name : t("aPerson")}</>;
}

/** A session's name as the reader may see it; "a session" where they can't. */
function SessionName({ session }: { readonly session: WorkspaceId }) {
	const { t } = useMessages(messages);
	const names = useNames();
	const held = useWorkspace(session, INFO);
	if (held.kind !== "ready") return <>{t("aSession")}</>;
	const { info } = held.held.data;
	return <>{names.place(info.kind, info.name)}</>;
}
