// A local shim for Elanor's `ContextMenu`, which Elanor 0.1.1 (the version this plugin gets) does not export: the same
// parts over Base UI's context menu, styled like Elanor's Menu popup with Elanor's semantic tokens, after Elanor's own
// `context-menu` and `menu` sources. Only the surface p2 Elanor's `selection-menu` and `composer/send-menu` use.
// Replace with Elanor's once this environment ships it.
import { ContextMenu as BaseContextMenu } from "@base-ui/react/context-menu";
import type { ReactNode } from "react";
import { mergeClassName } from "../utils/class-names.ts";
import styles from "./context-menu.module.css";

export type {
	ContextMenuPositionerProps,
	ContextMenuRootActions,
	ContextMenuRootChangeEventDetails,
	ContextMenuRootProps,
} from "@base-ui/react/context-menu";

export const Root = BaseContextMenu.Root;
export const Portal = BaseContextMenu.Portal;
export const Positioner = BaseContextMenu.Positioner;
export const Group = BaseContextMenu.Group;
export const GroupLabel = BaseContextMenu.GroupLabel;

export type ContextMenuTriggerProps = BaseContextMenu.Trigger.Props;

// React bubbles events from portaled descendants, such as the popup of a menu inside the trigger,
// through the trigger. Only presses on the trigger's own elements open the context menu. (Elanor's.)
function ignorePortaledTarget(event: {
	target: EventTarget | null;
	currentTarget: Element;
	preventBaseUIHandler: () => void;
}): void {
	if (!(event.target instanceof Node && event.currentTarget.contains(event.target))) {
		event.preventBaseUIHandler();
	}
}

/**
 * The area that opens the menu on right click or long press. On touch screens, a long press
 * opens the menu instead of selecting the area's text.
 */
export function Trigger({ ref, className, onContextMenu, onTouchStart, ...props }: ContextMenuTriggerProps) {
	return (
		<BaseContextMenu.Trigger
			{...props}
			ref={ref}
			className={mergeClassName(styles.trigger, className)}
			onContextMenu={(event) => {
				onContextMenu?.(event);
				ignorePortaledTarget(event);
			}}
			onTouchStart={(event) => {
				onTouchStart?.(event);
				ignorePortaledTarget(event);
			}}
		/>
	);
}

export interface MenuPopupProps extends BaseContextMenu.Popup.Props {}

/** The menu's surface, on Elanor's popup surface. */
export function Popup({ ref, className, ...props }: MenuPopupProps) {
	return <BaseContextMenu.Popup {...props} ref={ref} className={mergeClassName(styles.popup, className)} />;
}

export interface MenuItemProps extends BaseContextMenu.Item.Props {
	/** An icon at the item's start. */
	readonly icon?: ReactNode;
	/** An adornment at the item's end (a keyboard shortcut). */
	readonly endAdornment?: ReactNode;
}

/** One item of the menu, with Elanor's highlights on the popup's surface. */
export function Item({ ref, children, icon, endAdornment, className, ...props }: MenuItemProps) {
	return (
		<BaseContextMenu.Item {...props} ref={ref} className={mergeClassName(styles.item, className)}>
			{icon ? <span className={styles.icon}>{icon}</span> : null}
			<span className={styles.label}>{children}</span>
			{endAdornment ? <span className={styles.icon}>{endAdornment}</span> : null}
		</BaseContextMenu.Item>
	);
}

export type MenuSeparatorProps = BaseContextMenu.Separator.Props;

/** A line between groups of items. */
export function Separator({ className, ...props }: MenuSeparatorProps) {
	return <BaseContextMenu.Separator {...props} className={mergeClassName(styles.separator, className)} />;
}
