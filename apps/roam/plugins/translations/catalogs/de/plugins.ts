// The built-in plugins' titles and descriptions in German, by plugin name (their `plugin.json`s' English otherwise).

import type { PluginTextsEntry } from "@earendil-works/pi-roam/v1/web";

/** Every built-in plugin's German title and description. */
export const pluginTexts: PluginTextsEntry = {
	locale: "de",
	plugins: {
		"pi.agent-to-agent": {
			title: "Agent zu Agent",
			description:
				"Lässt den Hauptagenten einer Sitzung den Agenten anderer Sitzungen seines Agentennetzes schreiben, ihnen Fragen stellen, sie stoppen und denen antworten, die ihm geschrieben haben.",
		},
		"pi.auth": {
			title: "Anmeldemethoden",
			description:
				"Die Anmeldung bei externen Diensten wie Modellanbietern, MCP-Servern und Radius: das Anmeldeformular und die Rückkehr aus dem Browser zu Pi.",
		},
		"pi.backup": {
			title: "Sicherung",
			description:
				"Sichert die Sitzungen und Daten dieses Pi in einen Ordner auf einem seiner Rechner oder bei Radius und stellt ein neues Pi aus einer Sicherung wieder her.",
		},
		"pi.canvas": {
			title: "Board",
			description:
				"Gemeinsame Boards, auf denen Personen und Agenten zusammen skizzieren, live, mit den Zeigern aller.",
		},
		"pi.chrome": {
			title: "Seitenrahmen",
			description:
				"Der App-Wechsler und die Kacheln, die Plugins-Seite und die eigenen Einstellungen jeder Person, etwa Darstellung und Sprache.",
		},
		"pi.coding": {
			title: "Programmieren",
			description: "Die Programmier-App und ihre Arbeitsbereichsarten: Projekte und ihre Sitzungen.",
		},
		"pi.commands": {
			title: "Befehle und Tasten",
			description: "Befehle, die Befehlspalette und Tastenkürzel, mit einem Editor für die Tasten einer Person.",
		},
		"pi.control": {
			title: "Plugins",
			description:
				"Lässt Eigentümer und Agenten den Status jedes Plugins sehen, Plugins aus npm, Git oder einem Ordner hinzufügen, Änderungen anwenden und Pi neu starten.",
		},
		"pi.context": {
			title: "Kontextwerkzeuge",
			description:
				"Die Werkzeuge der Agenten für ihren eigenen Kontext: frühere Nachrichten ihrer Unterhaltung durchsuchen und lesen und an einen neuen Kontext übergeben.",
		},
		"pi.debug": {
			title: "Sitzungsinfo",
			description:
				"Ein Einblick zur Fehlersuche in eine Sitzung: ihre Unterhaltungen, der aufgelöste Prompt und die Werkzeuge, eine Aufzeichnung jedes Laufs, ihre Durable-Tasks und Dokumente und wo sie gespeichert ist.",
		},
		"pi.docs": {
			title: "Dokumentation",
			description:
				"Sagt jedem Agenten, was Pi und Pi Roam sind, und lässt ihn Pi Roams Dokumentation und die jedes Plugins lesen.",
		},
		"pi.environments": {
			title: "Rechner",
			description:
				"Die Rechner, auf denen Sitzungen arbeiten, darunter Dieses Gerät: wer einen Rechner verwenden darf, seine Verbindungen und HTTP-Anfragen, die von ihm aus gesendet werden.",
		},
		"pi.files": {
			title: "Dateien",
			description:
				"Die Dateien eines Rechners aus einer Sitzung: Durchsuchen, Vorschauen, Herunter- und Hochladen sowie die Anhänge des Eingabefelds.",
		},
		"pi.harness": {
			title: "Agenten-Laufzeit",
			description:
				"Führt die Agenten einer Sitzung aus und gibt ihnen ihre Werkzeuge: die, die jede Art hinzufügt, und die für die Arbeit mit Dingen und Orten.",
		},
		"pi.home": {
			title: "Startseite",
			description:
				"Die Startseiten-App: auf einem neuen Pi die Einführung in Pi Roam und die Wahl eines Modellanbieters; danach die Apps, die Dinge in Global und die Modelle.",
		},
		"pi.host-bridge": {
			title: "Desktop-App-Brücke",
			description: "Die Seite des Kanals zu den Desktop-Apps und der Radius-Shell.",
		},
		"pi.html-widgets": {
			title: "HTML-Widgets",
			description:
				"HTML-Widgets, die die Agenten schreiben, mit allen Versionen aufbewahrt und jeweils in einem eigenen abgeschotteten Rahmen angezeigt.",
		},
		"pi.layout": {
			title: "Bereichsanordnung",
			description: "Das Raster der Bereiche einer Seite: Teilungen, Chips und das Verschieben von Bereichen.",
		},
		"pi.markdown-documents": {
			title: "Markdown-Dokumente",
			description:
				"Markdown-Dokumente, die Agenten und Personen gemeinsam live bearbeiten, mit Kommentaren, die an den Agenten der Sitzung gehen.",
		},
		"pi.mcp": {
			title: "MCP-Server",
			description:
				"Model-Context-Protocol-Server, mit denen Pi sich verbindet, ihre Anmeldungen und Werkzeuge sowie die Server der mcp.json-Dateien.",
		},
		"pi.mentions": {
			title: "Erwähnungen",
			description:
				"Erwähnungen im Eingabefeld: @ Personen, Agenten und andere Erwähnungsarten, für den Agenten beim Senden aufgelöst.",
		},
		"pi.model-tools": {
			title: "Modellwerkzeuge",
			description:
				"Die Werkzeuge der Agenten zum Erzeugen von Bildern und zum Klassifizieren, mit den Modellen, die ihre Modellanbieter anbieten.",
		},
		"pi.onboarding": {
			title: "Bau dein Pi",
			description:
				"Eine Tour durch dein Pi für seine Eigentümer: die Dinge in Global, eine Sitzung und ihr Agent, was der Agent erstellt, und dein Pi auf deinem Handy. Starte sie über ihre Kachel auf der Startseite oder mit „Tour starten“ in einer neuen Sitzung in Programmieren.",
		},
		"pi.ports": {
			title: "Portweiterleitungen",
			description:
				"Gibt einem Programm, das an einem Port eines Rechners lauscht, eine eigene Adresse, privat oder öffentlich.",
		},
		"pi.preferences": {
			title: "Präferenzen",
			description:
				"Die eigenen Einstellungen jeder Person, etwa Farbschema und Sprache, die ihr in jeden Browser folgen, in dem sie sich anmeldet. Plugins können weitere hinzufügen.",
		},
		"pi.prompt": {
			title: "Prompt",
			description:
				"Was in den Prompt der Agenten kommt: Anweisungen, AGENTS.md-Dateien, Skills und Prompt-Vorlagen.",
		},
		"pi.providers": {
			title: "Modellanbieter",
			description:
				"Meldet Pi mit einem Abo oder einem API-Schlüssel bei den Modellen eines Anbieters an oder verbindet es mit einem kompatiblen Endpunkt unter einer beliebigen Adresse.",
		},
		"pi.public-address": {
			title: "Öffentliche Adresse",
			description:
				"Die Hostnamen, unter denen dieses Pi außer localhost antwortet, etwa der, den ein Reverse Proxy oder Tunnel an dieses Pi weiterleitet.",
		},
		"pi.radius": {
			title: "Radius",
			description:
				"Die Anmeldung des Pi bei Radius: seine Modelle, sein MCP-Server, seine Rechner und der Fernzugriff über Radius.",
		},
		"pi.runner": {
			title: "Sitzungs-Runner",
			description: "Führt den Worker jeder Sitzung als eigenen Prozess aus.",
		},
		"pi.search": {
			title: "Sitzungssuche",
			description: "Suche in den Unterhaltungen der Sitzungen, über einen Index, der neben den Daten des Pi liegt.",
		},
		"pi.secrets": {
			title: "Zugangsdaten",
			description:
				"Verschlüsselte Werte, Wiederherstellungsschlüssel und der Wechsel zwischen Dateitresor, macOS-Schlüsselbund und Plugin-Tresoren.",
		},
		"pi.sessions": { title: "Sitzungen", description: "Die Arbeitsbereichsart Sitzung und ihr Agent." },
		"pi.shell-env": {
			title: "Shell-Umgebung",
			description:
				"Die Umgebung der Login-Shell auf dem Rechner des Servers, verfolgt, wenn sich ihre Startdateien ändern.",
		},
		"pi.sign-in": {
			title: "Anmeldung",
			description: "Anmeldungen per Token, der Link des Eigentümers und die Einladungsseite.",
		},
		"pi.ssh": {
			title: "SSH-Hosts",
			description: "SSH-Hosts als Rechner: ihre Verbindungen, Schlüssel und die SSH-Aliase der Eigentümer.",
		},
		"pi.subagents": {
			title: "Subagenten",
			description:
				"Subagenten, die der Agent einer Sitzung startet: ihre Karten in der Unterhaltung und der Wechsel zur Unterhaltung eines Subagenten.",
		},
		"pi.git": {
			title: "Git",
			description:
				"Liest Git-Repositorys für den Bereich „Änderungen“: die Commits eines Branches, seit er den Standard-Branch verlassen hat, die nicht committeten Änderungen und ihre Diffs.",
		},
		"pi.terminals": {
			title: "Terminals",
			description:
				"Die Terminals einer Sitzung, vom Daemon des Rechners am Laufen gehalten, mit den Terminal-Werkzeugen der Agenten.",
		},
		"pi.things": {
			title: "Arbeitsbereiche",
			description:
				"Einstellungen und Teilen für Arbeitsbereiche und Dinge, die Dialoge zum Hinzufügen, Einladen, Verwalten und Verschieben sowie Personen und Gruppen.",
		},
		"pi.tools": {
			title: "Coding-Werkzeuge",
			description: "Die Coding-Werkzeuge read, write, edit und bash sowie ihre Karten in der Unterhaltung.",
		},
		"pi.transcript": {
			title: "Unterhaltung",
			description:
				"Die Unterhaltung und das Eingabefeld, mit seinen Schaltflächen, Vervollständigungen und Anhängen.",
		},
		"pi.vcs": {
			title: "Versionsverwaltung",
			description:
				"Die Änderungen einer Sitzung als Review: der Stapel vom Basis-Branch bis zur Arbeitskopie, Diffs und Kommentare zwischen Personen und dem Agenten. Backends wie Git kommen aus anderen Plugins.",
		},
		"pi.translations": {
			title: "Übersetzungen",
			description: "Die Texte der eingebauten Plugins in anderen Sprachen als Englisch.",
		},
	},
};
