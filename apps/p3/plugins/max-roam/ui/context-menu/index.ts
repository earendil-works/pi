// The local ContextMenu shim's barrel: the parts under one `ContextMenu` name, as Elanor exports its own, so the
// ported files that used Elanor's `ContextMenu` change only their import.
import * as parts from "./context-menu.tsx";

export type {
	ContextMenuPositionerProps,
	ContextMenuRootActions,
	ContextMenuRootChangeEventDetails,
	ContextMenuRootProps,
	ContextMenuTriggerProps,
	MenuItemProps,
	MenuPopupProps,
	MenuSeparatorProps,
} from "./context-menu.tsx";

export const ContextMenu = {
	Root: parts.Root,
	Trigger: parts.Trigger,
	Portal: parts.Portal,
	Positioner: parts.Positioner,
	Popup: parts.Popup,
	Item: parts.Item,
	Group: parts.Group,
	GroupLabel: parts.GroupLabel,
	Separator: parts.Separator,
};
