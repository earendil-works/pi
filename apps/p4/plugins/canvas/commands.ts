// The board view's commands (`/v1/web`'s commands): its tools, undo and redo, and the camera's zoom, each with its
// default keys, which a person may change. Declared once here and registered by the web facet; the board view
// implements them while it is shown (`useCommand`), so the keys do nothing on any other screen.

import type { Command } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import { canvasPlugin } from "./plugin.ts";

/** What the person does with a press on the board: pan it, draw with the pen, write a text, or erase. */
export type Tool = "hand" | "pen" | "text" | "eraser";

/** Each tool's command: picks it. */
export const TOOL_COMMANDS: Readonly<Record<Tool, Command>> = {
	hand: { id: canvasPlugin.id("hand"), title: messages.message("toolHand"), keys: ["h"] },
	pen: { id: canvasPlugin.id("pen"), title: messages.message("toolPen"), keys: ["p"] },
	text: { id: canvasPlugin.id("text"), title: messages.message("toolText"), keys: ["t"] },
	eraser: { id: canvasPlugin.id("eraser"), title: messages.message("toolEraser"), keys: ["e"] },
};

/** Undoes the person's last stroke, text or erase on the board. */
export const UndoCommand: Command = { id: canvasPlugin.id("undo"), title: messages.message("undo"), keys: ["mod+z"] };

/** Does again what the person undid last. */
export const RedoCommand: Command = {
	id: canvasPlugin.id("redo"),
	title: messages.message("redo"),
	keys: ["mod+shift+z", "mod+y"],
};

/** Fits the camera to the board's items. */
export const FitCommand: Command = { id: canvasPlugin.id("fit"), title: messages.message("fit"), keys: ["shift+1"] };

/** Zooms in about the view's centre. */
export const ZoomInCommand: Command = {
	id: canvasPlugin.id("zoom-in"),
	title: messages.message("zoomIn"),
	keys: ["mod+=", "="],
	repeats: true,
};

/** Zooms out about the view's centre. */
export const ZoomOutCommand: Command = {
	id: canvasPlugin.id("zoom-out"),
	title: messages.message("zoomOut"),
	keys: ["mod+-", "-"],
	repeats: true,
};

/** Zooms to 100% about the view's centre. */
export const ZoomResetCommand: Command = {
	id: canvasPlugin.id("zoom-reset"),
	title: messages.message("zoomReset"),
	keys: ["mod+0", "0"],
};

/** Every command the board view implements, for the web facet to register. */
export const BOARD_COMMANDS: readonly Command[] = [
	...Object.values(TOOL_COMMANDS),
	UndoCommand,
	RedoCommand,
	FitCommand,
	ZoomInCommand,
	ZoomOutCommand,
	ZoomResetCommand,
];
