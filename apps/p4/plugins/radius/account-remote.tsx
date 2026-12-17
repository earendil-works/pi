// The Radius thing's remote access in Settings → Radius, below its sign-in, while the Pi is signed in.
// The switch is an owner's to turn (anyone else reads it); on, the Pi opens at Radius for its owner alone.
// The Pi's name at Radius is an owner's to change, typed in place (Enter or Save stores it; emptied, the device's name
// stands, shown as the field's placeholder); anyone else reads it. One column on a phone and a desktop alike.

import { Button, Link } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	InputRow,
	type Result,
	RowHeading,
	RowList,
	SwitchRow,
	useAction,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import type { Managed } from "./account-settings.tsx";
import type { AccountSwitch, RemoteName, RemoteStatus } from "./contract.ts";
import { messages } from "./messages.ts";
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
				{owner ? (
					<NameField
						name={name}
						pending={action.pending}
						save={(next) => action.run((ctx) => manage.setRemoteName({ name: next }, ctx))}
					/>
				) : (
					<ValueRow
						data={{ "data-radius-remote-name": "" }}
						label={t("remoteName")}
						value={name.chosen ?? name.device}
					/>
				)}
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
			<ErrorLine text={action.error} />
		</>
	);
}

/**
 * The owner's field for the Pi's name at Radius: the chosen name, the device's as the placeholder; Enter or Save
 * stores the typed one (empty: none, the device's stands), and the field shows the stored name again once it is.
 */
function NameField({
	name,
	pending,
	save,
}: {
	readonly name: RemoteName;
	readonly pending: boolean;
	readonly save: (name: string | null) => Promise<Result<null>>;
}) {
	const { t } = useMessages(messages);
	const [draft, setDraft] = useState<string | undefined>(undefined);
	const typed = draft?.trim();
	const changed = typed !== undefined && typed !== (name.chosen ?? "");
	const store = async () => {
		if (!changed || pending) return;
		if ((await save(typed === "" ? null : typed)).kind === "done") setDraft(undefined);
	};
	return (
		<InputRow
			data={{ "data-radius-remote-name": "" }}
			description={t("remoteNameHint")}
			end={
				changed ? (
					<Button data-radius-remote-name-save="" disabled={pending} hierarchy="secondary" onClick={store}>
						{t("remoteNameSave")}
					</Button>
				) : undefined
			}
			label={t("remoteName")}
			onChange={setDraft}
			onSubmit={store}
			placeholder={name.device}
			value={draft ?? name.chosen ?? ""}
		/>
	);
}

/** What each status of remote access says. */
export const STATUS = {
	off: "remoteOff",
	connecting: "remoteConnecting",
	online: "remoteOnline",
	offline: "remoteOffline",
} as const satisfies Record<RemoteStatus["status"], string>;
