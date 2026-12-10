// The rail's foot (target §20, "The rail"; on a phone the drawer's foot): the person at the start (the chrome's
// `Account`, the app placing the account itself: their account menu on a desktop, the account sheet with its status
// lines on a phone) and at the end ⚙, Pi's Settings face in the app (`~settings` at Pi, a history entry) for anyone
// present at Pi, shown pressed while it is open.

import { IconButton } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	type AppChoice,
	navigate,
	SettingsIcon,
	targetPath,
	useMessages,
	useNames,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { Account } from "@earendil-works/p4/v1/web/chrome";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { SETTINGS_PIECE } from "./rail-model.ts";

/** The foot; `settingsOf` the place whose Settings face shows now, `choice` the app the ⚙'s address keeps. */
export function RailFoot({
	choice,
	settingsOf,
}: {
	readonly choice: AppChoice;
	readonly settingsOf: WorkspaceId | undefined;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	// Pi: the page's one hold (the chrome holds it for the page's life).
	const pi = useWorkspace(PI_WORKSPACE);
	const info = useWatch(pi.kind === "ready" ? pi.ref.info : undefined);
	const piSettings = info !== undefined && settingsOf === info.workspace;
	return (
		<div className={styles.railFoot} data-coding-rail-foot="">
			<Account />
			{info?.present === true ? (
				<IconButton
					aria-label={t("settingsOf", names.place(info.kind, info.name))}
					aria-pressed={piSettings}
					className={styles.gear}
					data-coding-pi-settings={piSettings ? "on" : "off"}
					hierarchy="tertiary"
					onClick={() => {
						const pi = { kind: "workspace", workspace: info.workspace } as const;
						if (!piSettings) navigate(targetPath([info.workspace], pi, choice, SETTINGS_PIECE));
					}}
				>
					<SettingsIcon />
				</IconButton>
			) : null}
		</div>
	);
}
