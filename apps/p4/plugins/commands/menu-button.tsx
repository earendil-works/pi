// Search opens the command menu with the focus as it was before the press
// (a press moves the focus to the button: the element focused at the pointer's down is where the menu's commands are
// found), after its placer's `onPress` (a drawer closing first).

import { IconButton, Stack, Tooltip } from "@earendil-works/elanor-react";
import { SearchIcon, useMessageText, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { useRef } from "react";
import { OpenMenu } from "./contract.web.ts";
import { FirstKeyCaps } from "./key-caps.tsx";
import type { MenuChannel } from "./menu-channel.ts";
import { messages } from "./messages.ts";

/** The button (see the file's head); `channel` reaches the menu's hold. */
export function MenuButton({
	channel,
	onPress,
}: {
	readonly channel: MenuChannel;
	readonly onPress?: (() => void) | undefined;
}) {
	const text = useMessageText();
	const label = text(messages.message("searchPi"));
	const phone = useNarrowViewport();
	const press = usePress((focused) => {
		onPress?.();
		// The drawer took focus from the main view. Start at the active pane after closing it.
		channel.ask({ kind: "root", focused: phone && onPress ? null : focused });
	});
	if (phone)
		return (
			<IconButton
				aria-label={label}
				data-command-menu-button=""
				density="compact"
				hierarchy="tertiary"
				onClick={press.click}
				onPointerDown={press.down}
			>
				<SearchIcon />
			</IconButton>
		);
	return <DesktopButton label={label} press={press} />;
}

/** The desktop's button, its tooltip the menu's name and its key. */
function DesktopButton({ label, press }: { readonly label: string; readonly press: Press }) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<IconButton
						aria-label={label}
						data-command-menu-button=""
						density="compact"
						hierarchy="tertiary"
						onClick={press.click}
						onPointerDown={press.down}
					/>
				}
			>
				<SearchIcon />
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>
						<Stack direction="row" align="center" gap="small">
							{label}
							<FirstKeyCaps command={OpenMenu.id} />
						</Stack>
					</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/** A button's press: the element focused before it, taken at the pointer's down. */
type Press = { readonly down: () => void; readonly click: (event: { readonly currentTarget: Element }) => void };

/**
 * A button's press with the element focused before it: taken at the pointer's down (before the press moves the focus);
 * a keyboard's press finds the button itself focused, which counts as nothing focused (the main view's commands).
 */
function usePress(open: (focused: Element | null) => void): Press {
	const before = useRef<Element | null>(null);
	return {
		down: () => {
			before.current = document.activeElement;
		},
		click: (event) => {
			const focused = before.current ?? document.activeElement;
			before.current = null;
			open(focused === event.currentTarget || focused === document.body ? null : focused);
		},
	};
}
