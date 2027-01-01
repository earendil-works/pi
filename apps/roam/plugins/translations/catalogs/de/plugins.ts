// The built-in plugins' titles and descriptions in German, by plugin name (their `plugin.json`s' English otherwise).

import type { PluginTextsEntry } from "@earendil-works/pi-roam/v1/web";

/** Every built-in plugin's German title and description. */
export const pluginTexts: PluginTextsEntry = {
	locale: "de",
	plugins: {
		"pi.agent-to-agent": {
			title: "Agent zu Agent",
			description:
				"Der Hauptagent einer Sitzung schreibt den Agenten anderer Sitzungen seines Agentennetzes, stellt ihnen Fragen, stoppt sie und antwortet denen, die ihm geschrieben haben.",
		},
		"pi.auth": {
			title: "Anmeldemethoden",
			description:
				"Anmeldeabläufe mit externen Diensten: Versuche und ihre Formulare sowie Rückleitungen aus dem Browser, die Pis eigener Callback entgegennimmt.",
		},
		"pi.backup": {
			title: "Sicherung",
			description:
				"Sicherungsziele, Hochladen und Wiederherstellung sowie das, was eine Wiederherstellung zusätzlich zum wiederhergestellten Pi übernimmt.",
		},
		"pi.canvas": {
			title: "Board",
			description:
				"Gemeinsame Boards, auf denen Personen und Agenten zusammen skizzieren, live, mit den Zeigern aller.",
		},
		"pi.chrome": {
			title: "Seitenrahmen",
			description:
				"Der Rahmen der Seite: der App-Wechsler und die Kacheln, die Plugins-Seite, die Einstellungen der Person, Darstellung und Sprache.",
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
				"Die Sicht des Eigentümers auf die Plugins: ihr Status, Anwenden und Neustart, für Personen und Agenten.",
		},
		"pi.context": {
			title: "Kontextwerkzeuge",
			description:
				"Die Werkzeuge der Agenten über ihren eigenen Kontext: frühere Nachrichten ihrer Unterhaltung durchsuchen und lesen und an einen neuen Kontext übergeben.",
		},
		"pi.debug": {
			title: "Sitzungsinfo",
			description:
				"Sitzungsinfo: ein Einblick zur Fehlersuche in eine Sitzung, ihre Unterhaltungen, den aufgelösten Prompt und die Werkzeuge, eine Aufzeichnung jedes Laufs, ihre Durable-Tasks und Dokumente und wo sie gespeichert ist.",
		},
		"pi.docs": {
			title: "Dokumentation",
			description:
				"Sagt jedem Agenten, was Pi und Pi Roam sind, und lässt ihn Pi Roams Dokumentation und die jedes Plugins lesen.",
		},
		"pi.environments": {
			title: "Rechner",
			description:
				"Die Rechnerschnittstelle, Dieses Gerät und die Rechnerregel, die Rechnerverbindungen und HTTP-Anfragen von einem Rechner aus.",
		},
		"pi.files": {
			title: "Dateien",
			description:
				"Die Dateien eines Rechners aus einer Sitzung: Durchsuchen, Vorschauen, Herunter- und Hochladen sowie die Anhänge des Eingabefelds.",
		},
		"pi.harness": {
			title: "Agenten-Laufzeit",
			description:
				"Die Laufzeit des Agenten im Worker einer Sitzung: die Werkzeuge und Teile der Arten sowie die Werkzeuge der Agenten für Dinge.",
		},
		"pi.home": {
			title: "Startseite",
			description:
				"Die Startseiten-App: die Einführung in Pi Roam, der erste Start eines neuen Pi (ein Modellanbieter, gewählt neben den Dingen in Global) und die Startseite danach (Apps, die Dinge in Global, Modelle).",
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
				"Markdown-Dokumente, die Agenten und Personen schreiben, mit allen Versionen aufbewahrt, mit Kommentaren, die an den Agenten der Sitzung gehen.",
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
				"Die Werkzeuge der Agenten zum Erzeugen von Bildern und zum Klassifizieren, über die Modelle, die ihre Modellanbieter anbieten.",
		},
		"pi.onboarding": {
			title: "Bau dein Pi",
			description:
				"Eine Tour durch dein echtes Pi für seine Eigentümer: die Dinge in Global, eine Sitzung und ihr Agent, was er erstellt, und dein Pi auf deinem Handy. „Tour starten“ öffnet sie von der Startseite oder aus einer neuen Sitzung in Programmieren.",
		},
		"pi.ports": {
			title: "Portweiterleitungen",
			description:
				"Portweiterleitungen: ein Programm an einem Port eines Rechners, erreichbar unter einer eigenen Adresse, privat oder öffentlich.",
		},
		"pi.preferences": {
			title: "Präferenzen",
			description:
				"Versionierte persönliche Werte, ihre Bedienelemente und die Abschnitte, die Plugins den Einstellungen einer Person hinzufügen.",
		},
		"pi.prompt": {
			title: "Prompt",
			description:
				"Was in den Prompt der Agenten kommt: Anweisungen, AGENTS.md-Dateien, Skills und Prompt-Vorlagen.",
		},
		"pi.providers": {
			title: "Modellanbieter",
			description: "Die Modellanbieter-Schnittstelle und ihre Arten und woher eine Anmeldung kommt.",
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
		"pi.roam-mcp": {
			title: "Roam MCP",
			description:
				"MCP-Clients mit ausgewählten Arbeitsbereichen verbinden und ihnen begrenzten, widerrufbaren Zugriff gewähren.",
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
				"Subagenten, die der Agent einer Sitzung startet, ihre Karten in der Unterhaltung und der Wechsel zu einem.",
		},
		"pi.git": {
			title: "Git",
			description:
				"Git-Repositorys für Reviews der Versionsverwaltung: die Commits eines Branches, seit er den Standard-Branch verlassen hat, die nicht committeten Änderungen und ihre Diffs.",
		},
		"pi.terminals": {
			title: "Terminals",
			description:
				"Die Terminals einer Sitzung, vom Daemon des Rechners am Laufen gehalten, mit den Terminal-Werkzeugen der Agenten.",
		},
		"pi.things": {
			title: "Arbeitsbereiche",
			description:
				"Die Seiten der Dinge-Schicht: Einstellungen, Teilen, die Dialoge zum Hinzufügen, Einladen, Verwalten und Verschieben, Personen und Gruppen.",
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
				"Die Änderungen einer Sitzung als Review: der Stapel vom Basis-Branch bis zur Arbeitskopie, Diffs und Kommentare zwischen Personen und dem Agenten. Backends (Git) kommen aus anderen Plugins.",
		},
		"pi.translations": {
			title: "Übersetzungen",
			description: "Die Texte der eingebauten Plugins in anderen Sprachen als Englisch.",
		},
	},
};
