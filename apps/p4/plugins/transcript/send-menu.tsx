// Send with its menu (Max's Composer spec, "Sending while the agent works"): a right click on Send, or a long press on
// a touch screen, opens a small menu just above it, its end on Send's end: Steer and Queue, each with its keys (none on
// a touch screen, which has none to show). Picking one sends the message that way. Send itself and Enter steer,
// Alt+Enter queues (the composer reads the key); with nothing written there is nothing to send, and no menu.

import { Composer, ContextMenu, KeyboardKey, KeyboardShortcut } from "@earendil-works/elanor-react";
import type { WhenBusy } from "@earendil-works/p4/v1/sessions";
import { useMessages, usePopup } from "@earendil-works/p4/v1/web";
import { Fragment, useMemo, useRef } from "react";
import styles from "./composer.module.css";
import { messages } from "./messages.ts";
import { useTouch } from "./touch.ts";

/** The items' keys as a Mac or an iPad names them: symbols side by side. */
const APPLE_KEYS = { steer: ["↵"], queue: ["⌥", "↵"], separator: "" };

/** The items' keys as other keyboards name them: names joined by "+". */
const OTHER_KEYS = { steer: ["Enter"], queue: ["Alt", "Enter"], separator: "+" };

/** Send, which steers, with its menu: `sendAs` sends the message as the item picked asks. */
export function SendMenu({
	sendAs,
	disabled,
}: {
	readonly sendAs: (whenBusy: WhenBusy) => void;
	/** Nothing is written: Send is disabled and the menu doesn't open. */
	readonly disabled: boolean;
}) {
	const { t } = useMessages(messages);
	const touch = useTouch();
	const actions = Composer.useActions();
	const popup = usePopup();
	// Read in the same event as the change: the press a long press ends with must not send as well.
	const open = useRef(false);
	const button = useRef<HTMLButtonElement>(null);
	// Placed against Send, not the pointer (a context menu's default).
	const anchor = useMemo(
		() => ({ getBoundingClientRect: () => button.current?.getBoundingClientRect() ?? new DOMRect() }),
		[],
	);
	const keys = touch ? undefined : /Mac|iPhone|iPad/.test(navigator.platform) ? APPLE_KEYS : OTHER_KEYS;
	return (
		<ContextMenu.Root
			disabled={disabled}
			open={popup.open}
			onOpenChange={(next) => {
				open.current = next;
				popup.onOpenChange(next);
			}}
		>
			<ContextMenu.Trigger render={<span className={styles.sendMenuTrigger} />}>
				<Composer.Submit
					aria-label={t("send")}
					data-composer-send=""
					disabled={disabled}
					onClick={(event) => {
						if (open.current) event.preventDefault();
					}}
					ref={button}
				/>
			</ContextMenu.Trigger>
			<ContextMenu.Portal>
				<ContextMenu.Positioner align="end" anchor={anchor} side="top" sideOffset={4}>
					<ContextMenu.Popup
						className={styles.sendMenu}
						data-composer-send-menu=""
						// Back to the text, not to Send (disabled once the message went); not on a touch screen, where the
						// focus would raise the keyboard.
						finalFocus={() => {
							if (!touch) actions.focus({ at: "caret" });
							return false;
						}}
					>
						<ContextMenu.Item
							className={styles.sendMenuItem}
							data-composer-send-as="steer"
							endAdornment={keys && <Keys keys={keys.steer} separator={keys.separator} />}
							onClick={() => sendAs("steer")}
						>
							{t("steer")}
						</ContextMenu.Item>
						<ContextMenu.Item
							className={styles.sendMenuItem}
							data-composer-send-as="followUp"
							endAdornment={keys && <Keys keys={keys.queue} separator={keys.separator} />}
							onClick={() => sendAs("followUp")}
						>
							{t("queue")}
						</ContextMenu.Item>
					</ContextMenu.Popup>
				</ContextMenu.Positioner>
			</ContextMenu.Portal>
		</ContextMenu.Root>
	);
}

/** An item's keys as keyboard keys, `separator` between them. */
function Keys({ keys, separator }: { readonly keys: readonly string[]; readonly separator: string }) {
	return (
		<KeyboardShortcut>
			{keys.map((key, at) => (
				<Fragment key={key}>
					{at === 0 ? null : separator}
					<KeyboardKey>{key}</KeyboardKey>
				</Fragment>
			))}
		</KeyboardShortcut>
	);
}
