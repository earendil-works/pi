// The plugins step's control, the tour's end: Open it in Coding (the session in the coding app), as the reference; the
// embedded session's composer holds the plugin prompt (`promptOf`). The press finishes the track.

import { ButtonLink } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { CodingApp } from "@earendil-works/p4/v1/coding";
import { useLinks, useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "../messages.ts";
import type { StepProps } from "../step-props.ts";
import styles from "./session-steps.module.css";

/** The plugins step's control (see the file's head). */
export function PluginsStep({ facts, moves }: StepProps) {
	const { sessionFact } = facts;
	return sessionFact.kind === "live" ? (
		<div className={styles.controls}>
			<OpenInCoding onOpen={moves.finish} session={sessionFact.session} />
		</div>
	) : null;
}

/** Open it in Coding: session `session` in the coding app, `onOpen` told on the press. */
function OpenInCoding({ session, onOpen }: { readonly session: WorkspaceId; readonly onOpen: () => void }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	return (
		<ButtonLink
			data-tour-open-coding=""
			hierarchy="primary"
			href={links.href({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp })}
			onClick={onOpen}
		>
			{t("openCoding")}
		</ButtonLink>
	);
}
