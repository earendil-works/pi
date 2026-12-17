// The port forwards' Settings part (`ForwardsSettings`): the forwards of every machine the reader sees at the place.
// A kind carrying no forwards (an SSH host) isn't shown. In a session's Settings it lists only what that session's
// agents opened. One column on a phone and a desktop alike.

import type { PersonId, SessionId, WorkspaceId } from "@earendil-works/p4/v1";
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
	useThing,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { type ComponentProps, memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import { type Forward, ForwardsOn, type Opened, type PortsId, PortsKind } from "./contract.ts";
import type { SessionPortForward, SessionPortForwardCount, SessionPortForwards } from "./contract.web.ts";
import { ForwardSettings, ForwardSheet } from "./forward-sheet.tsx";
import { messages } from "./messages.ts";
import { OpenSheet } from "./open-sheet.tsx";
import styles from "./ports.module.css";

/** Port forwards as Manage gives them. */
export type Managed = Access<typeof PortsKind.contract, "manage">;

/** The Settings part: see the file's head. */
export function ForwardsSettings(props: ThingSettingsProps<typeof PortsKind>) {
	return <PortForwardsList {...props} />;
}

/** Lists forwards in the place's settings part or the session pane. */
function PortForwardsList({
	workspace,
	thing,
	held,
	readOnly,
	onForward,
	session: givenSession,
}: Pick<ThingSettingsProps<typeof PortsKind>, "workspace" | "thing" | "held" | "readOnly"> &
	Pick<Partial<ComponentProps<typeof SessionPortForwards>>, "onForward"> & { readonly session?: SessionId | null }) {
	const { t } = useMessages(messages);
	const me = useMe();
	const machines = useMachines(workspace);
	const place = useWorkspace(givenSession === undefined ? workspace : undefined, INFO);
	// Opening, making public and closing are an owner's, and nobody's where the part is read only.
	const manage = readOnly || me?.kind !== "person" || !me.owner ? undefined : held.can.manage;
	if (machines.kind === "failed") return <ErrorLine text={machines.error} />;
	if (place.kind === "failed") return <ErrorLine text={place.error} />;
	if (machines.kind !== "ready" || (givenSession === undefined && place.kind === "loading")) return null;
	// A session's Settings lists what its agents opened; any other place (or one the reader can't read) every forward.
	const session =
		givenSession === undefined
			? place.kind === "ready" && place.held.data.info.kind === SessionWorkspace.name
				? workspace
				: null
			: givenSession;
	return (
		<div className={styles.part} data-ports-settings={session === null ? "place" : "session"}>
			{onForward === undefined ? <RowNote>{session === null ? t("settingsNote") : t("sessionNote")}</RowNote> : null}
			{machines.rows.map((row) => (
				<MachineForwards
					forwards={thing}
					key={row.machine}
					machine={row.machine}
					manage={manage}
					name={row.name}
					onForward={onForward}
					session={session}
					workspace={workspace}
				/>
			))}
		</div>
	);
}

const NO_READ = [] as const;

/** The existing machine and forward list, with its rows opening a full screen in the host pane. */
export function SessionPortForwardsView(scope: ComponentProps<typeof SessionPortForwards>) {
	const { session, ports, readOnly, onForward } = scope;
	const workspace = scope.session === undefined ? scope.workspace : scope.session;
	const kind = useThing(PortsKind, workspace, ports, NO_READ);
	if (kind.kind === "failed") return <ErrorLine text={kind.error} />;
	if (kind.kind !== "ready") return null;
	return (
		<PortForwardsList
			held={kind.held}
			onForward={onForward}
			readOnly={readOnly}
			session={session ?? null}
			thing={ports}
			workspace={workspace}
		/>
	);
}

/** Counts the same forwarded ports as the list, as each visible machine reports its rows. */
export function SessionPortForwardCountView(scope: ComponentProps<typeof SessionPortForwardCount>) {
	const { session, ports, children } = scope;
	const workspace = scope.session === undefined ? scope.workspace : scope.session;
	const machines = useMachines(workspace);
	const [counts, setCounts] = useState<ReadonlyMap<MachineId, number>>(() => new Map());
	const report = useCallback((machine: MachineId, count: number | undefined) => {
		setCounts((previous) => {
			if (previous.get(machine) === count) return previous;
			const next = new Map(previous);
			if (count === undefined) next.delete(machine);
			else next.set(machine, count);
			return next;
		});
	}, []);
	if (machines.kind !== "ready") return children(undefined);
	const ready = machines.rows.every(({ machine }) => counts.has(machine));
	const total = ready ? machines.rows.reduce((sum, { machine }) => sum + (counts.get(machine) ?? 0), 0) : undefined;
	return (
		<>
			{machines.rows.map(({ machine }) => (
				<MachineForwardCount
					key={machine}
					machine={machine}
					ports={ports}
					report={report}
					session={session}
					workspace={workspace}
				/>
			))}
			{children(total)}
		</>
	);
}

function MachineForwardCount({
	machine,
	ports,
	report,
	session,
	workspace,
}: {
	readonly machine: MachineId;
	readonly ports: PortsId;
	readonly report: (machine: MachineId, count: number | undefined) => void;
	readonly session: SessionId | undefined;
	readonly workspace: WorkspaceId;
}) {
	const held = useHeld(ForwardsOn, { workspace, forwards: ports, machine }, MACHINE);
	let count: number | undefined;
	if (held.kind === "ready") {
		const { status, forwards } = held.held.data;
		count =
			status.kind === "none"
				? 0
				: session === undefined
					? forwards.rows.length
					: forwards.rows.filter(({ opened }) => openedBy(opened, session)).length;
	} else if (held.kind === "unavailable") count = 0;
	useLayoutEffect(() => {
		report(machine, count);
		return () => report(machine, undefined);
	}, [count, machine, report]);
	return null;
}

/** A deep link checks that the port is visible here and was opened by this session's agents. */
export function SessionPortForwardView(scope: ComponentProps<typeof SessionPortForward>) {
	const { session, ports, readOnly, machine, forward, heading, onClosed } = scope;
	const workspace = scope.session === undefined ? scope.workspace : scope.session;
	const { t } = useMessages(messages);
	const me = useMe();
	const kind = useThing(PortsKind, workspace, ports, NO_READ);
	const listed = useHeld(ForwardsOn, { workspace, forwards: ports, machine }, ["forwards"]);
	const current = useRef(false);
	useLayoutEffect(() => {
		current.current = true;
		return () => {
			current.current = false;
		};
	}, []);
	const row =
		listed.kind === "ready"
			? listed.held.data.forwards.rows.find(
					(row) => row.forward === forward && (session === undefined || openedBy(row.opened, session)),
				)
			: undefined;
	const manage =
		readOnly || me?.kind !== "person" || !me.owner || kind.kind !== "ready" ? undefined : kind.held.can.manage;
	return (
		<>
			{heading(
				row?.name || (row === undefined ? t("kindTitle") : t("portOf", row.port)),
				row?.name ? t("portOf", row.port) : undefined,
			)}
			{listed.kind === "failed" ? <ErrorLine text={listed.error} /> : null}
			{kind.kind === "failed" ? <ErrorLine text={kind.error} /> : null}
			{listed.kind === "unavailable" ? <RowNote>{t("notLetIn")}</RowNote> : null}
			{listed.kind === "ready" && row === undefined ? <RowNote>{t("noForwards")}</RowNote> : null}
			{row === undefined ? null : (
				<ForwardSettings
					machine={machine}
					manage={manage}
					onClosed={() => {
						if (current.current) onClosed();
					}}
					row={row}
				/>
			)}
		</>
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
	onForward,
}: {
	readonly workspace: WorkspaceId;
	readonly forwards: PortsId;
	readonly machine: MachineId;
	readonly name: string;
	readonly manage: Managed | undefined;
	readonly session: WorkspaceId | null;
	readonly onForward?: ComponentProps<typeof SessionPortForwards>["onForward"] | undefined;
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
	const choose = onForward === undefined ? setShown : (forward: Forward["forward"]) => onForward(machine, forward);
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
					<ForwardRow key={row.forward} onChoose={choose} row={row} />
				))}
				{manage !== undefined && status.kind === "ready" && session === null ? (
					<ActionRow
						data={{ "data-ports-forward-port": machine }}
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
			data={{ "data-ports-forward": row.forward, "data-ports-public": row.public ? "" : undefined }}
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
