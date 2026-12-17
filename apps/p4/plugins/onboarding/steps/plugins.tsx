// The plugins step's control, the track's end. The coding track: Open it in Coding (the session in the coding app), as
// the reference; the embedded session's composer holds the plugin prompt (`promptOf`). The craft track ("Your first
// app"): Craft an app, opening it with its composer empty (Home's destination). Either press finishes the track.

import { ButtonLink } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { CodingApp } from "@earendil-works/p4/v1/coding";
import { useLinkHref, useLinks, useMessages } from "@earendil-works/p4/v1/web";
import { CRAFT_PATH } from "@earendil-works/p4/v1/web/home";
import { messages } from "../messages.ts";
import type { StepProps } from "../step-props.ts";
import styles from "./session-steps.module.css";

/** The plugins step's control (see the file's head). */
export function PluginsStep({ track, facts, moves }: StepProps) {
	const { sessionFact } = facts;
	switch (track) {
		case "coding":
			return sessionFact.kind === "live" ? (
				<div className={styles.controls}>
					<OpenInCoding onOpen={moves.finish} session={sessionFact.session} />
				</div>
			) : null;
		case "craft":
			return (
				<div className={styles.controls}>
					<CraftAnApp onOpen={moves.finish} />
				</div>
			);
	}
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

/** Craft an app, its composer empty, `onOpen` told on the press. */
function CraftAnApp({ onOpen }: { readonly onOpen: () => void }) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	return (
		<ButtonLink data-tour-craft-app="" hierarchy="primary" href={href(CRAFT_PATH)} onClick={onOpen}>
			{t("craftApp")}
		</ButtonLink>
	);
}
