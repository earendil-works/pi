// The Settings screen's header in the window's title bar: its path (`SettingsPath`) as the title, Close at the bar's
// end.

import { IconButton } from "@earendil-works/elanor-react";
import type { PathRow } from "@earendil-works/p4/v1";
import { CloseIcon, SettingsPath, type SettingsTarget, useMessages } from "@earendil-works/p4/v1/web";
import { TitleBarTitle } from "@earendil-works/p4/v1/web/chrome";
import styles from "./coding.module.css";
import { HeaderItem } from "./main-header.tsx";
import { messages } from "./messages.ts";

/** A Settings screen's path and its exit, independent of how deep the reader has gone. */
export function SettingsHeader({
	target,
	path,
	close,
}: {
	readonly target: SettingsTarget;
	readonly path: readonly PathRow[];
	readonly close: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			<TitleBarTitle title={<SettingsPath path={path} target={target} />} />
			<HeaderItem>
				<IconButton
					aria-label={t("closeView", t("settings"))}
					className={styles.gear}
					data-coding-settings-close=""
					hierarchy="tertiary"
					onClick={close}
				>
					<CloseIcon />
				</IconButton>
			</HeaderItem>
		</>
	);
}
