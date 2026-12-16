// The canvas plugin's texts people see: its ticks' labels and the refusals a person can cause.

import { canvasPlugin } from "./plugin.ts";

/** The canvas plugin's texts, by key. */
export const messages = canvasPlugin.messages({
	en: {
		plugin: "Canvas",
		kindTitle: "Board",
		tickRead: "Look",
		tickDraw: "Draw",
		tickWipe: "Clear the board",
		tickSnapshot: "Keep snapshots",
		fullItems: (max: number) =>
			`This board is full: it holds ${max.toLocaleString("en")} items at most. Erase some items to add more.`,
		fullPoints: (max: number) =>
			`This board holds no more pencil strokes: its strokes have ${max.toLocaleString("en")} points at most together. Erase some strokes to draw more.`,
		fullText: (max: number) =>
			`This board holds no more text: its texts have ${max.toLocaleString("en")} characters at most together. Shorten or erase some texts first.`,
		textTooLong: (max: number) => `A text holds ${max.toLocaleString("en")} characters at most.`,
		fullSnapshotBytes: (mib: number) =>
			`This snapshot doesn't fit: a board's snapshots take ${mib} MB at most together. Remove an older snapshot first.`,
		fullSnapshots: (max: number) => `This board keeps ${max} snapshots at most. Remove an older snapshot first.`,
		noSnapshot: "This snapshot is no longer kept.",
		notText: "Only a text's words can be changed.",
		view: "Board",
		board: "Board",
		tools: "Tools",
		toolPen: "Pen",
		toolText: "Text",
		toolEraser: "Eraser",
		colour: "Colour",
		ink: "Ink",
		gray: "Gray",
		red: "Red",
		orange: "Orange",
		yellow: "Yellow",
		green: "Green",
		blue: "Blue",
		violet: "Violet",
		stroke: "Width",
		thin: "Thin",
		medium: "Medium",
		thick: "Thick",
		undo: "Undo",
		redo: "Redo",
		fit: "Fit",
		zoomIn: "Zoom in",
		zoomOut: "Zoom out",
		zoomReset: "Zoom to 100%",
		here: "Here now",
		you: (name: string) => `${name} (you)`,
		agent: "Agent",
		clearTitle: "Clear this board?",
		clearText: "Every item on it goes, for everyone.",
		clearAct: "Clear",
		empty: "Draw with the pen, or write a text.",
		viewOnly: "You can look at this board, not draw on it.",
		noSession: "A board's selection goes to the agent of the session the board is in: this one is in none.",
		mayNotSend: "You may not send messages to this session's agent.",
		itemsGone: "The items you selected are no longer on the board.",
	},
});
