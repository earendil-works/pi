// Search opens the command menu with the focus as it was before the press
// (a press moves the focus to the button: the element focused at the pointer's down is where the menu's commands are
// found), after its placer's `onPress` (a drawer closing first).

import { Button, IconButton, Stack, Tooltip } from "@earendil-works/elanor-react";
import { SearchIcon, useMessageText, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useRef } from "react";
import { OpenMenu } from "./contract.web.ts";
import { FirstKeyCaps } from "./key-caps.tsx";
import type { MenuChannel } from "./menu-channel.ts";
import { messages } from "./messages.ts";

/** The button (see the file's head); `channel` reaches the menu's hold. */
export function MenuButton({
	channel,
	children,
	onPress,
	tipSide,
}: {
	readonly channel: MenuChannel;
	readonly children?: ReactNode;
	readonly onPress?: (() => void) | undefined;
	readonly tipSide?: "top" | "bottom" | "inline-start" | "inline-end" | undefined;
}) {
	const text = useMessageText();
	const label = text(messages.message("searchPi"));
	const phone = useNarrowViewport();
	const press = usePress((focused) => {
		onPress?.();
		// The drawer took focus from the main view. Start at the active pane after closing it.
		channel.ask({ kind: "root", focused: phone && onPress ? null : focused });
	});
	const props = {
		"aria-label": label,
		"data-command-menu-button": "",
		onClick: press.click,
		onPointerDown: press.down,
	} as const;
	const button =
		children === undefined ? (
			<IconButton {...props} density="compact" hierarchy="tertiary">
				<SearchIcon />
			</IconButton>
		) : (
			<Button {...props} hierarchy="tertiary" iconStart={<SearchIcon />}>
				{children}
			</Button>
		);
	if (phone) return button;
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={button} />
			<Tooltip.Portal>
				<Tooltip.Positioner side={tipSide}>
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
