// A machine's forwarding prerequisite or failure. Only the two setup problems have a Global destination.

import { CodeSnippet, Collapsible, CopyButton, Link, Notice, Stack } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type Problem, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { RadiusAccount, messages as radius } from "@earendil-works/pi-roam/v1/radius";
import {
	RowNote,
	useLinks,
	useMessages,
	useMessageText,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";

/** The short reason to show beside the setup link, without the carrier's navigation instructions. */
export function setupReason({ message }: Problem): "signedOut" | "remoteOff" | undefined {
	if (message.namespace !== radius.namespace) return undefined;
	if (message.key === "forwardsSignedOut") return "signedOut";
	if (message.key === "forwardsRemoteOff") return "remoteOff";
	return undefined;
}

/** Each affected machine keeps its reason. Only the first links to the shared setup. */
export function ForwardProblem({ problem, link }: { readonly problem: Problem; readonly link: boolean }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { message, details } = problem;
	const reason = setupReason(problem);
	if (reason !== undefined) {
		return (
			<RowNote data={{ "data-ports-unavailable": message.key }}>
				{t(reason)}
				{link ? <Setup /> : null}
			</RowNote>
		);
	}
	return (
		<Notice.Root data-ports-unavailable={message.key} defaultOpen live={false} semantic="negative">
			<Notice.Icon />
			<Notice.Title>{text(message)}</Notice.Title>
			{details === "" ? null : (
				<Notice.Detail>
					<Collapsible.Root>
						<Collapsible.Trigger data-ports-details-toggle="">{t("details")}</Collapsible.Trigger>
						<Collapsible.Panel>
							<Stack align="start" gap="xxSmall">
								<CodeSnippet data-ports-details="">{details}</CodeSnippet>
								<CopyButton
									aria-label={t("copyDetails")}
									copiedLabel={t("copied")}
									errorLabel={t("copyFailed")}
									value={details}
								/>
							</Stack>
						</Collapsible.Panel>
					</Collapsible.Root>
				</Notice.Detail>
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
		<>
			<br />
			<Link
				data-ports-setup=""
				href={links.href({ kind: "thing", workspace: pi, thing: account.thing }, { kind: "settings" })}
			>
				{text(radius.message("openSettings"))}
			</Link>
		</>
	);
}
