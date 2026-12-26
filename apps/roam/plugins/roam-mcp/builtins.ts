// Adapters for shipped kinds. Name each member explicitly so new ones don't opt in.
import { str } from "@earendil-works/pi-roam/v1";
import { BOARD_ITEM_METHODS, BoardItems, BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { VersionRow, WIDGET_CONTENT_METHODS, WidgetKind, WidgetState } from "@earendil-works/pi-roam/v1/html-widgets";
import { DOCUMENT_TEXT_METHODS, DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { expose } from "./contract.server.ts";

const actions = { make: true, rename: true, remove: true };

/** Only these content kinds. Projects and sessions can configure machines or launch agents. */
export const builtins = [
	expose(DocumentKind, {
		...actions,
		// The things layer adds name to every kind.
		state: { name: str() },
		methods: {
			readText: DOCUMENT_TEXT_METHODS.readText,
			writeText: DOCUMENT_TEXT_METHODS.writeText,
			edit: DOCUMENT_TEXT_METHODS.edit,
		},
		readOnlyMethods: ["readText"],
		verbs: { readText: "read", writeText: "write" },
	}),
	expose(BoardKind, {
		...actions,
		state: { items: BoardItems },
		methods: {
			readItems: BOARD_ITEM_METHODS.readItems,
			add: BOARD_ITEM_METHODS.add,
			change: BOARD_ITEM_METHODS.change,
			erase: BOARD_ITEM_METHODS.erase,
			restore: BOARD_ITEM_METHODS.restore,
			clear: BOARD_ITEM_METHODS.clear,
		},
		readOnlyMethods: ["readItems"],
		verbs: { readItems: "read", add: "draw" },
	}),
	expose(WidgetKind, {
		...actions,
		state: { newest: VersionRow, widgetState: WidgetState },
		methods: {
			readVersion: WIDGET_CONTENT_METHODS.readVersion,
			writeVersion: WIDGET_CONTENT_METHODS.writeVersion,
			edit: WIDGET_CONTENT_METHODS.edit,
			changeState: WIDGET_CONTENT_METHODS.changeState,
		},
		readOnlyMethods: ["readVersion"],
		verbs: { readVersion: "read", writeVersion: "write", widgetState: "state" },
	}),
];
