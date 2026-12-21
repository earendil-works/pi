// Chat mode's switch in the composer, right after Attach: an icon toggle, pressed while chat mode is on, its tooltip
// saying where messages go. A press keeps the focus in the text (the composer's controls do), so a phone's keyboard
// stays up; on a touch screen there is no tooltip to hover, and the field's placeholder says the mode too.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { ForumIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import styles from "./composer.module.css";
import { keepFocusOnControls } from "./composer-buttons.tsx";
import { messages } from "./messages.ts";

/** The switch of `ComposerProps.chat`: on while `on`, `toggle` switching it. */
export function ChatToggle({ on, toggle }: { readonly on: boolean; readonly toggle: () => void }) {
	const { t } = useMessages(messages);
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<IconButton
						aria-label={t("chatMode")}
						aria-pressed={on}
						className={styles.chatToggle}
						data-composer-chat-mode={on ? "on" : "off"}
						density="default"
						hierarchy="tertiary"
						onClick={toggle}
						onMouseDown={keepFocusOnControls}
					/>
				}
			>
				<ForumIcon />
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side="top">
					<Tooltip.Popup>{on ? t("chatModeOn") : t("chatModeOff")}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
