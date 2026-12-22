// A machine's forwarding prerequisite or failure. Only the two setup problems have a Global destination: for remote
// access off, an owner gets Radius's own offer of it (`RemoteAccessOffer`, which turns it on in place), anyone else the
// link to Global → Radius; signed out, everyone the link.

import { CodeSnippet, Collapsible, CopyButton, Link, Notice, Stack } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type Problem, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { RadiusAccount, messages as radius } from "@earendil-works/pi-roam/v1/radius";
import {
	RowNote,
	useComponent,
	useLinks,
	useMe,
	useMessages,
	useMessageText,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { RemoteAccessOffer } from "@earendil-works/pi-roam/v1/web/radius";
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
	if (reason === "remoteOff" && link) return <RemoteOff />;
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

/** Remote access off, with the way on: an owner's offer from Radius under the reason, else the link beside it. */
function RemoteOff() {
	const { t } = useMessages(messages);
	const me = useMe();
	const Offer = useComponent(RemoteAccessOffer);
	const owner = me?.kind === "person" && me.owner;
	if (!owner || Offer === undefined) {
		return (
			<RowNote data={{ "data-ports-unavailable": "forwardsRemoteOff" }}>
				{t("remoteOff")}
				<Setup />
			</RowNote>
		);
	}
	return (
		<>
			<RowNote data={{ "data-ports-unavailable": "forwardsRemoteOff" }}>{t("remoteOff")}</RowNote>
			<Offer />
		</>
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
