// This device's Radius agent (pi-env) as a switch: on adds this device to Radius, off removes it there, after a
// question when the agent was installed by hand. Below it how the agent stands as the server judged it (who manages it,
// a take-over, the app's background item: `AgentManager`) and the notes of its last install (Linux's lingering), or why
// it can't be used; a revoked agent installed by hand offers its uninstall (another manager's says it removes it); an
// agent of another account or Radius offers Replace, after a question. Nothing while it is unread or where the platform
// has none. Drawn in Global → Radius's machines and on This device's Settings, read only for anyone but an owner
// (`changes` none); one column, desktop and phone alike.

import type { MessagesOf, Translator } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	ConfirmSheet,
	ErrorLine,
	type Owned,
	type PlainAccess,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { AgentManager, DeviceAgent } from "./contract.ts";
import { messages } from "./messages.ts";
import type { RadiusThisDevice } from "./own.ts";
import { ProblemNotice } from "./problem-notice.tsx";

/** An owner's changes to the agent, as the Radius thing and This device's Settings give them. */
export type DeviceChanges = Pick<PlainAccess<typeof RadiusThisDevice>, "setDevice" | "replaceDevice" | "manageDevice"> &
	Owned;

/** Who manages an agent that isn't this server's (see `AgentManager`). */
type ManagedBy = Extract<AgentManager, { kind: "other" }>["by"];

/** macOS's System Settings at Login Items & Extensions. */
const LOGIN_ITEMS = "x-apple.systempreferences:com.apple.LoginItems-Settings.extension";

/** The question open: removing an agent installed by hand, or replacing another account's. */
type Asking = "remove" | "replace" | undefined;

/** The rows: see the file's head. */
export function DeviceAgentRows({
	device,
	changes,
}: {
	readonly device: DeviceAgent;
	readonly changes: DeviceChanges | undefined;
}) {
	const { t } = useMessages(messages);
	const switching = useAction(changes);
	const [asking, setAsking] = useState<Asking>(undefined);
	const on = device.kind === "on";
	const other = on && device.manager.kind === "other" ? device.manager : undefined;
	const byHand = other?.by.kind === "hand";
	const handOver = other?.handOver ?? null;
	const loginItemOff = on && device.manager.kind === "loginItemOff" ? device.manager.app : null;
	// A live update can withdraw the action while the question is open. Don't let an old answer act on a new agent.
	const question = byHand ? "remove" : device.kind === "other" ? "replace" : undefined;
	if (asking !== undefined && (changes === undefined || asking !== question)) setAsking(undefined);
	if (!isShown(device)) return null;
	const offerable = device.kind === "on" || device.kind === "off" || device.kind === "revoked";
	const set = (checked: boolean) => {
		if (changes === undefined) return;
		if (!checked && byHand) setAsking("remove");
		else void switching.run((ctx) => changes.setDevice({ on: checked }, ctx));
	};
	return (
		<>
			<RowList data={{ "data-radius-device": device.kind }}>
				<SwitchRow
					checked={on}
					data={{ "data-radius-device-switch": "" }}
					description={
						device.kind === "unavailable"
							? t("deviceSignedOut")
							: device.kind === "revoked"
								? revokedWords(device.by, t)
								: t("deviceHint")
					}
					disabled={switching.pending}
					label={t("deviceSwitch")}
					onChange={changes !== undefined && offerable ? set : undefined}
				/>
				{device.kind === "on" ? (
					<ValueRow
						label={t("statusLabel")}
						description={<span data-radius-device-relay={device.relay}>{stateLine(device, t)}</span>}
					/>
				) : null}
				{handOver !== null && changes !== undefined ? (
					<ActionRow
						data={{ "data-radius-device-manage": "" }}
						disabled={switching.pending}
						label={t("deviceManage", handOver.name)}
						onChoose={() => void switching.run((ctx) => changes.manageDevice({}, ctx))}
					/>
				) : null}
				{loginItemOff !== null ? (
					<ActionRow
						data={{ "data-radius-device-login-items": "" }}
						href={LOGIN_ITEMS}
						label={t("deviceLoginItemsOpen")}
					/>
				) : null}
				{device.kind === "revoked" && device.by.kind === "hand" && changes !== undefined ? (
					<ActionRow
						danger
						data={{ "data-radius-device-uninstall": "" }}
						disabled={switching.pending}
						label={t("deviceUninstall")}
						onChoose={() => void switching.run((ctx) => changes.setDevice({ on: false }, ctx))}
					/>
				) : null}
				{device.kind === "other" && changes !== undefined ? (
					<ActionRow
						danger
						data={{ "data-radius-device-replace": "" }}
						disabled={switching.pending}
						label={t("deviceReplace")}
						onChoose={() => setAsking("replace")}
					/>
				) : null}
			</RowList>
			{device.kind === "on"
				? device.notes.map((note) => (
						<RowNote data={{ "data-radius-device-note": "" }} key={note}>
							{note}
						</RowNote>
					))
				: null}
			{handOver !== null && changes !== undefined ? <RowNote>{t("deviceManageHint")}</RowNote> : null}
			{loginItemOff !== null ? (
				<RowNote data={{ "data-radius-device-login-item-off": "" }}>
					{t("deviceLoginItemOff", loginItemOff.name)}
				</RowNote>
			) : null}
			{device.kind === "other" ? (
				<RowNote data={{ "data-radius-device-other": "" }}>
					{device.name === null
						? t("deviceOther", device.gateway ?? "")
						: t("deviceOtherNamed", device.name, device.gateway ?? "")}
				</RowNote>
			) : null}
			{device.kind === "failed" ? <ProblemNotice problem={device.problem} /> : null}
			<ErrorLine text={switching.error} />
			{asking === undefined || changes === undefined ? null : (
				<ConfirmSheet
					act={asking === "remove" ? t("deviceRemoveConfirm") : t("deviceReplaceConfirm")}
					data={{ "data-radius-device-confirm": asking }}
					onClose={() => setAsking(undefined)}
					onConfirm={(ctx) =>
						asking === "remove" ? changes.setDevice({ on: false }, ctx) : changes.replaceDevice({}, ctx)
					}
					text={asking === "remove" ? t("deviceRemoveHint") : t("deviceReplaceHint")}
					title={asking === "remove" ? t("deviceRemoveTitle") : t("deviceReplaceTitle")}
				/>
			)}
		</>
	);
}

/** Whether agent `device` shows at all: read, and of a platform that has one. */
export function isShown(device: DeviceAgent): boolean {
	return device.kind !== "reading" && !(device.kind === "unavailable" && device.why === "platform");
}

/** The plugin's texts in the page's language (`useMessages(messages).t`). */
type Words = Translator<(typeof messages)["namespace"], MessagesOf<typeof messages>>;

/** How agent `device`, on, stands: its link to Radius, who manages it unless this server does, its version. */
function stateLine(device: Extract<DeviceAgent, { kind: "on" }>, t: Words): string {
	const parts = [relayWords(device, t)];
	if (device.manager.kind === "other") parts.push(byWords(device.manager.by, t));
	if (device.version !== null) parts.push(t("deviceVersion", device.version));
	return parts.join(" · ");
}

/** A revoked agent `by` manages, in words: whether it is left as it is or its manager removes it. */
function revokedWords(by: ManagedBy, t: Words): string {
	switch (by.kind) {
		case "hand":
			return t("deviceRevoked");
		case "command":
			return t("deviceRevokedByCommand");
		case "named":
			return t("deviceRevokedBy", by.name);
	}
}

/** Who manages an agent, in words. */
function byWords(by: ManagedBy, t: Words): string {
	switch (by.kind) {
		case "hand":
			return t("deviceByHand");
		case "command":
			return t("deviceManagedByCommand");
		case "named":
			return t("deviceManagedBy", by.name);
	}
}

/** Its link to Radius in words: as remote access words it, and not running where its relay or service is stopped. */
function relayWords(device: Extract<DeviceAgent, { kind: "on" }>, t: Words): string {
	switch (device.relay) {
		case "connected":
			return t("online");
		case "connecting":
			return t("remoteConnecting");
		case "retrying":
			return t("remoteOffline");
		case "stopped":
			return t("deviceStopped");
		case "unknown":
			return device.service === "running" ? t("unknown") : t("deviceStopped");
	}
}
