// German catalog for pi.canvas.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/canvas";

export const catalog = {
	namespace: "pi.canvas",
	locale: "de",
	messages: {
		plugin: "Canvas",
		kindTitle: "Board",
		tickRead: "Ansehen",
		tickDraw: "Zeichnen",
		tickWipe: "Board leeren",
		tickSnapshot: "Snapshots aufbewahren",
		fullItems: (max: number) =>
			`Dieses Board fasst höchstens ${max.toLocaleString("de")} Elemente: Radiere zuerst einige aus.`,
		fullPoints: "Dieses Board fasst keine weiteren Stiftstriche: Radiere zuerst einige aus.",
		fullSnapshots: (max: number) => `Dieses Board bewahrt höchstens ${max} Snapshots auf: Entferne zuerst einen.`,
		noSnapshot: "Dieser Snapshot wird nicht mehr aufbewahrt.",
		notText: "Nur die Worte eines Textes lassen sich ändern.",
		noSession:
			"Eine Auswahl auf einem Board geht an den Agenten der Sitzung, in der das Board liegt: dieses liegt in keiner.",
		mayNotSend: "Du darfst dem Agenten dieser Sitzung keine Nachrichten senden.",
		itemsGone: "Die ausgewählten Elemente sind nicht mehr auf dem Board.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
