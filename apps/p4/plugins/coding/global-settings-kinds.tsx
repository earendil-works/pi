// The settings whose values or membership belong directly to Global.

import { idOf, type ManagedRow, type ThingId, type WorkspaceId } from "@earendil-works/p4/v1";
import { BackupKind } from "@earendil-works/p4/v1/backup";
import { type MachineId, MachineV1 } from "@earendil-works/p4/v1/environments";
import { type ForwardId, PortsKind } from "@earendil-works/p4/v1/ports";
import { messages as providers } from "@earendil-works/p4/v1/providers";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import { VaultSettingsKind } from "@earendil-works/p4/v1/secrets";
import { SessionDefaultsKind } from "@earendil-works/p4/v1/sessions";
import { SubagentToolsKind } from "@earendil-works/p4/v1/subagents";
import {
	ActionRow,
	ComputerIcon,
	ErrorLine,
	RowList,
	RowNote,
	ThingPart,
	useKindIcon,
	useManagedThings,
	useMessages,
	useNames,
	useRegistry,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { ThingPages } from "@earendil-works/p4/v1/web/kit";
import { SessionPortForwardCount, SessionPortForwards } from "@earendil-works/p4/v1/web/ports";
import { useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { LocationPicker, useNearestDefaults } from "@earendil-works/p4/v1/web/sessions";
import type { ReactNode } from "react";
import type { GlobalKindSetting } from "./global-settings-route.ts";
import { LoadoutHeader } from "./loadout-header.tsx";
import { messages } from "./messages.ts";

export const GLOBAL_KINDS = {
	defaults: SessionDefaultsKind,
	subagents: SubagentToolsKind,
	"port-forwards": PortsKind,
	backup: BackupKind,
	radius: RadiusAccount,
	vault: VaultSettingsKind,
} as const;

/** The actual defaults a new session starts with, in a single row. */
export function GlobalDefaultsRow({
	workspace,
	onOpen,
	current,
}: {
	readonly workspace: WorkspaceId;
	readonly onOpen: () => void;
	readonly current: boolean;
}) {
	const defaults = useNearestDefaults(workspace);
	const models = useSessionModels(workspace, "new");
	const { t } = useMessages(providers);
	const value = defaults.kind === "ready" ? defaults.defaults : undefined;
	const selection = value?.model;
	const model =
		selection === undefined || selection === null || models.kind !== "ready"
			? undefined
			: models.rows
					.find((row) => row.provider === selection.provider)
					?.models.find((row) => row.model === selection.model);
	return (
		<GlobalKindRow
			current={current}
			onOpen={onOpen}
			setting="defaults"
			workspace={workspace}
			value={
				value === undefined ? undefined : (
					<>
						{selection === null ? t("noModel") : (model?.name ?? selection?.model)}
						{selection !== null && model?.reasoning !== false ? ` · ${selection?.thinking ?? ""}` : null}
						{" · "}
						<LocationPicker look="summary" takes="choice" value={value.location} workspace={workspace} />
					</>
				)
			}
		/>
	);
}

/** The row for an installed kind, including the agent tools that a person may manage but not hold. */
export function GlobalKindRow({
	workspace,
	setting,
	onOpen,
	current,
	value,
}: {
	readonly workspace: WorkspaceId;
	readonly setting: GlobalKindSetting;
	readonly onOpen: () => void;
	readonly current: boolean;
	readonly value?: ReactNode;
}) {
	const { t, locale } = useMessages(messages);
	const names = useNames();
	const icon = useKindIcon();
	const pages = useRegistry(ThingPages);
	const kind = GLOBAL_KINDS[setting];
	const rows = useManagedThings(workspace, { kind });
	if (pages?.get(kind.name) === undefined) return null;
	const row = rows.kind === "ready" ? localSetting(rows.rows) : undefined;
	const state =
		setting === "subagents" && rows.kind === "ready"
			? t(row?.available && row.blocked === null ? "loadoutOn" : "loadoutOff")
			: undefined;
	const entry = (shown: ReactNode) => (
		<ValueRow
			data={{ "data-global-kind": setting, "data-current": current ? "" : undefined }}
			Icon={icon(kind.name)}
			label={names.kind(kind.name)}
			onChoose={onOpen}
			value={shown}
		/>
	);
	const ports = setting === "port-forwards" && row !== undefined && row.letIn ? idOf(PortsKind, row) : undefined;
	return ports === undefined ? (
		entry(value ?? state)
	) : (
		<SessionPortForwardCount ports={ports} workspace={workspace}>
			{(count) => entry(count?.toLocaleString(locale))}
		</SessionPortForwardCount>
	);
}

/** The form the kind already registers, with a way to make it when no copy exists. */
export function GlobalKindScreen({
	workspace,
	setting,
	onBack,
	backLabel,
	onMake,
	onManage,
	onForward,
	unavailable,
}: {
	readonly workspace: WorkspaceId;
	readonly setting: GlobalKindSetting;
	readonly onBack: () => void;
	readonly backLabel: string;
	readonly onMake: () => void;
	readonly onManage: (thing: ThingId) => void;
	readonly onForward?: (machine: MachineId, forward: ForwardId) => void;
	readonly unavailable: (thing: ThingId) => ReactNode;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const icon = useKindIcon();
	const kind = GLOBAL_KINDS[setting];
	const rows = useManagedThings(workspace, { kind });
	const held = useWorkspace(workspace, ["makes"]);
	const row = rows.kind === "ready" ? localSetting(rows.rows) : undefined;
	const mayMake =
		held.kind === "ready" && held.held.can.make !== undefined && held.held.data.makes.includes(kind.name);
	const readable = row?.available === true && row.letIn && row.blocked === null;
	const ports = setting === "port-forwards" && readable ? idOf(PortsKind, row) : undefined;
	if (row !== undefined && !readable) return unavailable(row.thing);
	return (
		<>
			<LoadoutHeader backLabel={backLabel} Icon={icon(kind.name)} onBack={onBack} title={names.kind(kind.name)} />
			{rows.kind === "failed" ? <ErrorLine text={rows.error} /> : null}
			{rows.kind === "loading" ? <RowNote>{t("loading")}</RowNote> : null}
			{rows.kind === "unavailable" ? <RowNote>{t("notAvailable")}</RowNote> : null}
			{row === undefined ? null : (
				<>
					{readable ? <ThingPart part="Status" readOnly={false} thing={row.thing} workspace={workspace} /> : null}
					{ports !== undefined && onForward !== undefined ? (
						<SessionPortForwards onForward={onForward} ports={ports} readOnly={false} workspace={workspace} />
					) : readable ? (
						<ThingPart part="Settings" readOnly={false} thing={row.thing} workspace={workspace} />
					) : null}
					<RowList>
						<ValueRow label={t("globalManageThing")} onChoose={() => onManage(row.thing)} />
					</RowList>
				</>
			)}
			{row === undefined && mayMake ? (
				<RowList>
					<ActionRow label={t("newKind", names.kind(kind.name))} onChoose={onMake} />
				</RowList>
			) : null}
		</>
	);
}

function localSetting(rows: readonly ManagedRow[]) {
	return rows.findLast((row) => row.from === null);
}

/** Every machine shown by the existing kind interface, independent of which plugin provides it. */
export function GlobalMachines({
	workspace,
	onOpen,
	onBack,
	backLabel,
}: {
	readonly workspace: WorkspaceId;
	readonly onOpen: (thing: ThingId) => void;
	readonly onBack: () => void;
	readonly backLabel: string;
}) {
	const { t } = useMessages(messages);
	const rows = useManagedThings(workspace, { kind: MachineV1 });
	const icon = useKindIcon();
	return (
		<>
			<LoadoutHeader backLabel={backLabel} Icon={ComputerIcon} onBack={onBack} title={t("globalMachines")} />
			{rows.kind === "failed" ? <ErrorLine text={rows.error} /> : null}
			{rows.kind === "loading" ? <RowNote>{t("loading")}</RowNote> : null}
			{rows.kind === "unavailable" ? <RowNote>{t("notAvailable")}</RowNote> : null}
			{rows.kind !== "ready" ? null : (
				<RowList>
					{rows.rows.map((row) => (
						<ValueRow
							data={{ "data-global-machine": row.thing }}
							Icon={icon(row.kind)}
							key={row.thing}
							label={row.name}
							onChoose={() => onOpen(row.thing)}
						/>
					))}
				</RowList>
			)}
		</>
	);
}

export function GlobalMachinesRow({
	workspace,
	onOpen,
	current,
}: {
	readonly workspace: WorkspaceId;
	readonly onOpen: () => void;
	readonly current: boolean;
}) {
	const { t, locale } = useMessages(messages);
	const machines = useMachines(workspace);
	const rows = machines.kind === "ready" ? machines.rows : undefined;
	return (
		<ValueRow
			data={{ "data-global-machines": "", "data-current": current ? "" : undefined }}
			Icon={ComputerIcon}
			label={t("globalMachines")}
			onChoose={onOpen}
			value={rows?.length === 1 ? rows[0]?.name : rows?.length.toLocaleString(locale)}
		/>
	);
}
