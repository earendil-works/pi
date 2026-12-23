// Send with its menu of Steer and Queue (Max's Composer spec, "Sending while the agent works"), and with chat mode the
// other way (Send to Pi, Send to people).

import { Composer, KeyboardKey, KeyboardShortcut } from "@earendil-works/elanor-react";
import type { SendTo, WhenBusy } from "@earendil-works/pi-roam/v1/sessions";
import { ContextMenu, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useHaptic } from "@earendil-works/pi-roam/v1/web/host-bridge";
import { Fragment, useMemo, useRef } from "react";
import styles from "./composer.module.css";
import { messages } from "./messages.ts";
import { useTouch } from "./touch.ts";

/** The items' keys as a Mac or an iPad names them: symbols side by side. */
const APPLE_KEYS = { steer: ["↵"], queue: ["⌥", "↵"], other: ["⌘", "↵"], separator: "" };

/** The items' keys as other keyboards name them: names joined by "+". */
const OTHER_KEYS = { steer: ["Enter"], queue: ["Alt", "Enter"], other: ["Ctrl", "Enter"], separator: "+" };

/**
 * Send, which steers, with its menu: `sendAs` sends the message as the item picked asks; with chat mode, an item sends
 * it to `other`, the other way from the mode's (Send to Pi, Send to people).
 */
export function SendMenu({
	sendAs,
	other,
	disabled,
}: {
	readonly sendAs: (whenBusy: WhenBusy, to?: SendTo) => void;
	readonly other: SendTo | undefined;
	/** Nothing is written: Send is disabled and the menu doesn't open. */
	readonly disabled: boolean;
}) {
	const { t } = useMessages(messages);
	const touch = useTouch();
	const actions = Composer.useActions();
	const opened = usePopup();
	const haptic = useHaptic();
	// Read in the same event as the change: the press a long press ends with must not send as well.
	const open = useRef(false);
	// The menu's popup, its change noted in `open` as it happens (the spread keeps the answer's link to its overlay).
	const popup = useMemo(
		() => ({
			...opened,
			onOpenChange: (next: boolean) => {
				open.current = next;
				// A long press opened it: felt under the finger that covers it.
				if (next) haptic("medium");
				opened.onOpenChange(next);
			},
		}),
		[opened, haptic],
	);
	const button = useRef<HTMLButtonElement>(null);
	// Placed against Send, not the pointer (a context menu's default).
	const anchor = useMemo(
		() => ({ getBoundingClientRect: () => button.current?.getBoundingClientRect() ?? new DOMRect() }),
		[],
	);
	const keys = touch ? undefined : /Mac|iPhone|iPad/.test(navigator.platform) ? APPLE_KEYS : OTHER_KEYS;
	return (
		<ContextMenu.Root disabled={disabled} popup={popup}>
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
						{other === undefined ? null : (
							<ContextMenu.Item
								className={styles.sendMenuItem}
								data-composer-send-to={other}
								endAdornment={keys && <Keys keys={keys.other} separator={keys.separator} />}
								onClick={() => sendAs("steer", other)}
							>
								{other === "agent" ? t("sendToPi") : t("sendToPeople")}
							</ContextMenu.Item>
						)}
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
