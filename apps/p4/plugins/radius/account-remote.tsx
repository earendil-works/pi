// The Radius thing's remote access in Settings → Radius, below its sign-in, while the Pi is signed in.
// The switch is an owner's to turn (anyone else reads it); on, the Pi opens at Radius for its owner and people with access.
// The Pi's name at Radius is an owner's to change, typed in place (Enter or Save stores it; emptied, the device's name
// stands, shown as the field's placeholder); anyone else reads it. One column on a phone and a desktop alike.

import { Button, Link } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { PortsKind, messages as portsMessages } from "@earendil-works/p4/v1/ports";
import {
	ErrorLine,
	InputRow,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useLinks,
	useMessages,
	useThings,
	useWatch,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import type { Managed } from "./account-settings.tsx";
import { type AccountSwitch, MAX_REMOTE_NAME_LENGTH, type RemoteName, type RemoteStatus } from "./contract.ts";
import { messages } from "./messages.ts";
import { SETTINGS } from "./own.ts";
import { ProblemNotice } from "./problem-notice.tsx";

/**
 * The remote access rows: see the file's head. `owner`: the reader is an owner; `fixed`: whether a lock from the config
 * files fixes a switch (then read only).
 */
export function AccountRemote({
	manage,
	owner,
	fixed,
}: {
	readonly manage: Managed;
	readonly owner: boolean;
	readonly fixed: (field: AccountSwitch) => boolean;
}) {
	const { t } = useMessages(messages);
	const on = useWatch(manage.remote);
	const status = useWatch(manage.remoteStatus);
	const name = useWatch(manage.remoteName);
	const action = useAction(manage);
	if (on === undefined || status === undefined || name === undefined) return null;
	return (
		<>
			<RowHeading>{t("remote")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={on}
					data={{ "data-radius-remote": "" }}
					description={t("remoteHint")}
					disabled={action.pending}
					label={t("remoteSwitch")}
					onChange={
						owner && !fixed("remote")
							? (next) => action.run((ctx) => manage.setRemote({ on: next }, ctx))
							: undefined
					}
				/>
			</RowList>
			<ErrorLine text={action.error} />
			<RowList>
				<ValueRow
					data={{ "data-radius-remote-status": status.status }}
					label={t("statusLabel")}
					value={t(STATUS[status.status])}
				/>
				{status.status === "online" && status.url !== null ? (
					<ValueRow
						control={
							<Link data-radius-remote-url="" href={status.url} rel="noopener noreferrer" target="_blank">
								{t("remoteOpen")}
							</Link>
						}
						label={t("atRadius")}
					/>
				) : null}
			</RowList>
			{status.status === "offline" ? <ProblemNotice problem={status.problem} /> : null}
			{owner ? (
				<NameField manage={manage} name={name} />
			) : (
				<RowList>
					<ValueRow
						data={{ "data-radius-remote-name": "" }}
						label={t("remoteName")}
						value={name.chosen ?? name.device}
					/>
				</RowList>
			)}
			<PortForwards />
		</>
	);
}

/** The name saves independently of remote access. A reply must not discard typing since Save. */
function NameField({ manage, name }: { readonly manage: Managed; readonly name: RemoteName }) {
	const { t } = useMessages(messages);
	const action = useAction(manage);
	const [draft, setDraft] = useState<string>();
	const typed = draft?.trim();
	const changed = typed !== undefined && typed !== (name.chosen ?? "");
	const tooLong = changed && Array.from(typed).length > MAX_REMOTE_NAME_LENGTH;
	const store = async () => {
		if (!changed || tooLong || action.pending) return;
		const result = await action.run((ctx) => manage.setRemoteName({ name: typed === "" ? null : typed }, ctx));
		if (result.kind === "done") setDraft((now) => (now === draft ? undefined : now));
	};
	return (
		<>
			<RowList>
				<InputRow
					data={{ "data-radius-remote-name": "" }}
					end={
						<Button
							data-radius-remote-name-save=""
							disabled={!changed || tooLong}
							hierarchy="secondary"
							onClick={store}
							pending={action.pending}
						>
							{t("remoteNameSave")}
						</Button>
					}
					label={t("remoteName")}
					onChange={setDraft}
					onSubmit={store}
					placeholder={name.device}
					value={draft ?? name.chosen ?? ""}
				/>
			</RowList>
			<ErrorLine text={tooLong ? t("remoteNameLimit", MAX_REMOTE_NAME_LENGTH) : action.error} />
			<RowNote>{t("remoteNameHint")}</RowNote>
		</>
	);
}

/** Existing forwards can still be managed while signed out or remote access is off. Never open a session's override. */
export function PortForwards({ heading }: { readonly heading?: boolean }) {
	const global = useWorkspace(PI_WORKSPACE, ["info"]);
	const info = global.kind === "ready" ? global.held.data.info : undefined;
	return info?.present ? <OpenPorts pi={info.workspace} heading={heading} /> : null;
}

/** Only link to the Global thing while this reader is let in. */
function OpenPorts({ pi, heading }: { readonly pi: WorkspaceId; readonly heading: boolean | undefined }) {
	const { t } = useMessages(messages);
	const ports = useMessages(portsMessages);
	const links = useLinks();
	const list = useThings(pi, { kind: PortsKind });
	const row = list.kind === "ready" ? list.rows[0] : undefined;
	if (!row?.available || !row.ticks.includes("read")) return null;
	return (
		<>
			{heading ? <RowHeading>{t("remote")}</RowHeading> : null}
			<RowList>
				<ValueRow
					data={{ "data-radius-open-ports": "" }}
					href={links.href({ kind: "thing", workspace: pi, thing: row.thing }, SETTINGS)}
					label={ports.t("kindTitle")}
				/>
			</RowList>
		</>
	);
}

/** What each status of remote access says. */
export const STATUS = {
	off: "remoteOff",
	connecting: "remoteConnecting",
	online: "remoteOnline",
	offline: "remoteOffline",
} as const satisfies Record<RemoteStatus["status"], string>;
