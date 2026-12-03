// A context menu for selected text: p2 Elanor's `Root`, `Trigger`, `Positioner`, `Popup` and `Item` over Elanor's
// ContextMenu (here the local shim in ../context-menu, as Elanor 0.1.1 does not export it), `Bar`, actions
// for the selection on a touch screen, and `copy`; every other part is the shim's own.
// `selection.ts` reads the selection (where it is, what it says, whether a point is on it) for both.
import { ContextMenu } from "../context-menu/index.ts";

export type { SelectedPart } from "./selection.ts";
export type {
	SelectionMenuBarProps,
	SelectionMenuItemProps,
	SelectionMenuItems,
	SelectionMenuPopupProps,
	SelectionMenuPositionerProps,
	SelectionMenuRootProps,
	SelectionMenuSelection,
	SelectionMenuTriggerProps,
} from "./selection-menu.tsx";
export { Bar, copy, Item, Popup, Positioner, Root, Trigger } from "./selection-menu.tsx";

export const Portal = ContextMenu.Portal;
export const Group = ContextMenu.Group;
export const GroupLabel = ContextMenu.GroupLabel;
export const Separator = ContextMenu.Separator;
