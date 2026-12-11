// The Radius thing's remote access, below its sign-in in its Settings part while the Pi is signed in, as rows: the
// switch "Register this Pi with Radius" (an owner's to turn; anyone else reads it), saying that the Pi then opens at
// Radius for its owner alone; how its link stands (off, connecting, connected, retrying); once connected, the Pi's page
// in the Radius shell as a link; while retrying, why, in a notice. One column on a phone and a desktop alike.

import { Link } from "@earendil-works/elanor-react";
import type { WithTicks } from "@earendil-works/p4/v1";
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
import type { RadiusAccount, RemoteLink } from "./contract.ts";
import { messages } from "./messages.ts";
import { ProblemNotice } from "./problem-notice.tsx";

/** The Radius thing as Manage gives it. */
type Managed = WithTicks<typeof RadiusAccount.contract, ["manage"]>;

/** The remote access rows: see the file's head. `owner`: the reader is an owner. */
export function AccountRemote({ manage, owner }: { readonly manage: Managed; readonly owner: boolean }) {
	const { t } = useMessages(messages);
	const on = useWatch(manage.remote);
	const link = useWatch(manage.link);
	const action = useAction();
	if (on === undefined || link === undefined) return null;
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
					data={{ "data-radius-link": link.status }}
					label={t("remoteStatus")}
					value={t(STATUS[link.status])}
				/>
				{link.status === "connected" && link.url !== null ? (
					<ValueRow
						control={
							<Link data-radius-remote-url="" href={link.url} rel="noopener noreferrer" target="_blank">
								{t("remoteOpen")}
							</Link>
						}
						label={t("atRadius")}
					/>
				) : null}
			</RowList>
			{link.status === "retrying" ? <ProblemNotice problem={link.problem} /> : null}
			<ErrorLine text={action.error} />
		</>
	);
}

/** What each status of the link says. */
const STATUS = {
	off: "remoteOff",
	connecting: "remoteConnecting",
	connected: "remoteConnected",
	retrying: "remoteRetrying",
} as const satisfies Record<RemoteLink["status"], string>;
