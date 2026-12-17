// Port forwards in Session Settings use the ports plugin's rows and forward details.

import { idOf, type SessionId, type WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { type ForwardId, PortsKind, messages as portMessages } from "@earendil-works/p4/v1/ports";
import {
	ErrorLine,
	inEffectOf,
	RowNote,
	SettingsEthernetIcon,
	useManagedThings,
	useMessages,
	useRegistry,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { ThingPages } from "@earendil-works/p4/v1/web/kit";
import { SessionPortForward, SessionPortForwardCount, SessionPortForwards } from "@earendil-works/p4/v1/web/ports";
import { LoadoutHeader } from "./loadout-header.tsx";
import { SessionOverrideSettings } from "./loadout-override.tsx";
import { messages } from "./messages.ts";

/** Opens the session's port forwards when the ports plugin is enabled. */
export function PortForwardsSettingsRow({
	session,
	onOpen,
}: {
	readonly session: SessionId;
	readonly onOpen: () => void;
}) {
	const { t, locale } = useMessages(messages);
	const { t: ports } = useMessages(portMessages);
	const pages = useRegistry(ThingPages);
	const listed = useManagedThings(session, { kind: PortsKind });
	if (pages?.get(PortsKind.name) === undefined) return null;
	const active = listed.kind === "ready" ? inEffectOf(listed.rows, PortsKind.name) : undefined;
	const portThing = active === undefined ? undefined : idOf(PortsKind, active);
	const hidden = active === undefined && listed.kind === "ready" && listed.rows.at(-1)?.hidden === true;
	const row = (count: number | undefined) => (
		<ValueRow
			data={{ "data-loadout-port-forwards": "" }}
			Icon={SettingsEthernetIcon}
			label={ports("kindTitle")}
			onChoose={onOpen}
			value={hidden ? t("hiddenHere") : count?.toLocaleString(locale)}
		/>
	);
	return portThing === undefined ? (
		row(undefined)
	) : (
		<SessionPortForwardCount key={portThing} ports={portThing} session={session}>
			{row}
		</SessionPortForwardCount>
	);
}

/** Lists forwards belonging to this session and the controls for inheriting the ports configuration. */
export function PortForwardsSettingsScreen({
	session,
	onBack,
	backLabel,
	onForward,
	onMake,
}: {
	readonly session: SessionId;
	readonly onBack: () => void;
	readonly backLabel: string;
	readonly onForward: (machine: MachineId, forward: ForwardId) => void;
	readonly onMake: () => void;
}) {
	const { t: ports } = useMessages(portMessages);
	const listed = useManagedThings(session, { kind: PortsKind });
	const active = listed.kind === "ready" ? inEffectOf(listed.rows, PortsKind.name) : undefined;
	const portThing = active === undefined ? undefined : idOf(PortsKind, active);
	return (
		<>
			<LoadoutHeader
				Icon={SettingsEthernetIcon}
				backLabel={backLabel}
				onBack={onBack}
				subtitle={ports("sessionNote")}
				title={ports("kindTitle")}
			/>
			<SessionOverrideSettings
				disabledNote={ports("hiddenLine")}
				label={ports("kindTitle")}
				onMake={onMake}
				session={session}
				setting={PortsKind}
			/>
			{portThing === undefined ? null : (
				<SessionPortForwards
					onForward={onForward}
					ports={portThing}
					readOnly={active?.from !== null}
					session={session}
				/>
			)}
		</>
	);
}

/** A forward's direct address and its existing owner controls, with Back to the ports list. */
export function PortForwardSettingsScreen(
	scope: (
		| {
				readonly session: SessionId;
				readonly workspace?: never;
		  }
		| {
				readonly workspace: WorkspaceId;
				readonly session?: never;
		  }
	) & {
		readonly onBack: () => void;
		readonly backLabel: string;
		readonly machine: MachineId;
		readonly forward: ForwardId;
	},
) {
	const { onBack, backLabel, machine, forward } = scope;
	const workspace = scope.session === undefined ? scope.workspace : scope.session;
	const { t } = useMessages(messages);
	const { t: ports } = useMessages(portMessages);
	const listed = useManagedThings(workspace, { kind: PortsKind });
	const active = listed.kind === "ready" ? inEffectOf(listed.rows, PortsKind.name) : undefined;
	const portThing = active === undefined ? undefined : idOf(PortsKind, active);
	const heading = (title: string, subtitle?: string) => (
		<LoadoutHeader
			Icon={SettingsEthernetIcon}
			backLabel={backLabel}
			onBack={onBack}
			subtitle={subtitle}
			title={title}
		/>
	);
	if (portThing === undefined) {
		return (
			<>
				{heading(ports("kindTitle"))}
				{listed.kind === "failed" ? (
					<ErrorLine text={listed.error} />
				) : (
					<RowNote>{t(listed.kind === "loading" ? "loading" : "notAvailable")}</RowNote>
				)}
			</>
		);
	}
	return (
		<SessionPortForward
			forward={forward}
			heading={heading}
			key={`${machine}/${forward}`}
			machine={machine}
			onClosed={onBack}
			ports={portThing}
			readOnly={active?.from !== null}
			{...(scope.session === undefined ? { workspace } : { session: scope.session })}
		/>
	);
}
