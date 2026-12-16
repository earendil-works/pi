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
			`Dieses Board ist voll: Es fasst höchstens ${max.toLocaleString("de")} Elemente. Radiere einige aus, um mehr hinzuzufügen.`,
		fullPoints: (max: number) =>
			`Dieses Board fasst keine weiteren Stiftstriche: Seine Striche haben zusammen höchstens ${max.toLocaleString("de")} Punkte. Radiere einige Striche aus, um mehr zu zeichnen.`,
		fullText: (max: number) =>
			`Dieses Board fasst keinen weiteren Text: Seine Texte haben zusammen höchstens ${max.toLocaleString("de")} Zeichen. Kürze oder entferne zuerst einige Texte.`,
		textTooLong: (max: number) => `Ein Text fasst höchstens ${max.toLocaleString("de")} Zeichen.`,
		fullSnapshotBytes: (mib: number) =>
			`Dieser Snapshot passt nicht: Die Snapshots eines Boards brauchen zusammen höchstens ${mib} MB. Entferne zuerst einen älteren Snapshot.`,
		fullSnapshots: (max: number) =>
			`Dieses Board bewahrt höchstens ${max} Snapshots auf. Entferne zuerst einen älteren Snapshot.`,
		noSnapshot: "Dieser Snapshot wird nicht mehr aufbewahrt.",
		notText: "Nur die Worte eines Textes lassen sich ändern.",
		view: "Board",
		board: "Board",
		tools: "Werkzeuge",
		toolPen: "Stift",
		toolText: "Text",
		toolEraser: "Radierer",
		colour: "Farbe",
		ink: "Tinte",
		gray: "Grau",
		red: "Rot",
		orange: "Orange",
		yellow: "Gelb",
		green: "Grün",
		blue: "Blau",
		violet: "Violett",
		stroke: "Breite",
		thin: "Dünn",
		medium: "Mittel",
		thick: "Dick",
		undo: "Rückgängig",
		redo: "Wiederholen",
		fit: "Einpassen",
		zoomIn: "Vergrößern",
		zoomOut: "Verkleinern",
		zoomReset: "Auf 100 % zoomen",
		here: "Gerade hier",
		you: (name: string) => `${name} (du)`,
		agent: "Agent",
		sendToAgent: "An den Agenten senden",
		noteLabel: "Notiz für den Agenten",
		noteHint: "Worauf soll der Agent schauen? (optional)",
		send: "Senden",
		sentRegion: "Was die Ansicht zeigte",
		sentItems: (count: number) => (count === 1 ? "1 Element" : `${count} Elemente`),
		clearTitle: "Dieses Board leeren?",
		clearText: "Alle Elemente darauf verschwinden, für alle.",
		clearAct: "Leeren",
		empty: "Zeichne mit dem Stift oder schreibe einen Text.",
		viewOnly: "Du kannst dieses Board ansehen, aber nicht darauf zeichnen.",
		noSession:
			"Eine Auswahl auf einem Board geht an den Agenten der Sitzung, in der das Board liegt: dieses liegt in keiner.",
		mayNotSend: "Du darfst dem Agenten dieser Sitzung keine Nachrichten senden.",
		itemsGone: "Die ausgewählten Elemente sind nicht mehr auf dem Board.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
