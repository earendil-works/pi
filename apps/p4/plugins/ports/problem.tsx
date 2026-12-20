// A machine's forwarding prerequisite or failure. Only the two setup problems have a Global destination.

import { CodeSnippet, Notice } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type Problem, type WorkspaceId } from "@earendil-works/p4/v1";
import { RadiusAccount, messages as radius } from "@earendil-works/p4/v1/radius";
import {
	RowList,
	RowNote,
	useLinks,
	useMessageText,
	useThings,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";

/** Expected setup states use a plain note; a failure keeps the carrier's diagnostic behind its explanation. */
export function ForwardProblem({ problem }: { readonly problem: Problem }) {
	const text = useMessageText();
	const { message, details } = problem;
	if (
		message.namespace === radius.namespace &&
		(message.key === "forwardsSignedOut" || message.key === "forwardsRemoteOff")
	) {
		return (
			<>
				<RowNote data={{ "data-ports-unavailable": message.key }}>{text(message)}</RowNote>
				<Setup />
			</>
		);
	}
	return (
		<Notice.Root data-ports-unavailable={message.key} live={false} semantic="negative">
			<Notice.Icon />
			{details === "" ? (
				<Notice.Title>{text(message)}</Notice.Title>
			) : (
				<>
					<Notice.Trigger data-ports-details-toggle="">{text(message)}</Notice.Trigger>
					<Notice.Detail>
						<CodeSnippet data-ports-details="">{details}</CodeSnippet>
					</Notice.Detail>
				</>
			)}
		</Notice.Root>
	);
}

/** A session reader need not be present in Global, or have access to the account there. */
function Setup() {
	const hold = useWorkspace(PI_WORKSPACE, ["info"]);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	return info?.present === true ? <SetupLink pi={info.workspace} /> : null;
}

function SetupLink({ pi }: { readonly pi: WorkspaceId }) {
	const links = useLinks();
	const text = useMessageText();
	const accounts = useThings(pi, { kind: RadiusAccount });
	const account = accounts.kind === "ready" ? accounts.rows[0] : undefined;
	return account === undefined ? null : (
		<RowList>
			<ValueRow
				data={{ "data-ports-setup": "" }}
				label={text(radius.message("openSettings"))}
				href={links.href({ kind: "thing", workspace: pi, thing: account.thing }, { kind: "settings" })}
			/>
		</RowList>
	);
}
