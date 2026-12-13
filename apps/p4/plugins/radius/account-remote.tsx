// The Radius thing's remote access, below its sign-in in Settings → Radius while the Pi is signed in, as rows under
// "Remote access": the switch "Remote access" (an owner's to turn; anyone else reads it), saying that the Pi then opens
// at Radius for its owner alone; its status (off, connecting, online, offline and trying again); once online, the Pi's
// page in the Radius shell as a link; while offline, why, in a notice. One column on a phone and a desktop alike.

import { Link } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	RowHeading,
	RowList,
	SwitchRow,
	useAction,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import type { HeldAccount, Managed } from "./account-settings.tsx";
import type { RemoteStatus } from "./contract.ts";
import { messages } from "./messages.ts";
import { ProblemNotice } from "./problem-notice.tsx";

/** The remote access rows: see the file's head. `owner`: the reader is an owner. */
export function AccountRemote({
	held,
	manage,
	owner,
}: {
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly owner: boolean;
}) {
	const { t } = useMessages(messages);
	const on = useWatch(manage.remote);
	const status = useWatch(manage.remoteStatus);
	const action = useAction(held);
	if (on === undefined || status === undefined) return null;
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
					onChange={owner ? (next) => action.run((ctx) => manage.setRemote({ on: next }, ctx)) : undefined}
				/>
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

/** What each status of remote access says. */
export const STATUS = {
	off: "remoteOff",
	connecting: "remoteConnecting",
	online: "remoteOnline",
	offline: "remoteOffline",
} as const satisfies Record<RemoteStatus["status"], string>;
