// German catalog for pi.things.

import type { MessagesOf, thingsMessages as messages, Translation } from "@earendil-works/pi-roam/v1";

export const catalog = {
	namespace: "pi.things",
	locale: "de",
	messages: {
		notGiven: "Du hast hier keinen Zugriff darauf.",
		notAvailable: "Nicht verfügbar",
		noView: "Hier gibt es noch keine Ansicht dafür.",
		selectionUnknown: "Diese Liste ist nicht verfügbar.",
		targetNamesTooMany: "Zu viele Namen auf einmal angefragt.",
		catchingUp: "Dies wurde gerade aktualisiert. Versuche es gleich erneut.",
		restoreInProgress: "Eine Wiederherstellung läuft: Pi nimmt keine Änderungen an, bis sie fertig ist.",
		restoreUnderway: "Eine Wiederherstellung läuft bereits.",
		restartToContinue: "Pi wurde aktualisiert, während es lief. Starte Pi neu, um diese Sitzung zu verwenden.",
		unknownError: "Etwas ist schiefgelaufen.",
		versionNeeded: (title: string, version: string, owner: boolean) =>
			`Das braucht eine andere Version von ${title}${version === "" ? "" : ` (${version} ist installiert)`}. ${owner ? "Aktualisiere" : "Bitte einen Eigentümer,"} ${title} oder das Plugin, das dies zeigt${owner ? "" : ", zu aktualisieren"}.`,
		versionNeededWithin: (title: string, owner: boolean) =>
			`${title} braucht eine andere Version eines Plugins, das es nutzt. ${owner ? "Aktualisiere deine Plugins." : "Bitte einen Eigentümer, die Plugins zu aktualisieren."}`,
		pluginMissing: (title: string, owner: boolean) =>
			`Das braucht ${title}, das nicht installiert ist. ${owner ? "Installiere es, um dies zu verwenden." : "Bitte einen Eigentümer, es zu installieren."}`,
		pluginOff: (title: string, owner: boolean) =>
			`Das braucht ${title}, das ausgeschaltet ist. ${owner ? "Schalte es ein, um dies zu verwenden." : "Bitte einen Eigentümer, es einzuschalten."}`,
		notReachable: "Dies ist von hier aus nicht erreichbar.",
		tickPresent: "Anwesend",
		tickRequest: "Anfragen",
		tickMake: "Erstellen",
		tickMove: "Verschieben",
		tickHide: "Deaktivieren",
		tickRename: "Umbenennen",
		tickShare: "Teilen",
		tickSetHome: "Startseite für alle festlegen",
		tickChange: "Gruppe verwalten",
		requestPlaceUnavailable: "Der Arbeitsbereich ist nicht verfügbar.",
		requestAskerUnavailable: "Die anfragende Person ist nicht mehr verfügbar.",
		requestSessionUnavailable: "Die anfragende Sitzung ist nicht mehr verfügbar.",
		requestTypeUnavailable: "Dieser Anfragetyp ist nicht verfügbar.",
		requestLifetime: "Die Anfrage kann nicht so lange offen bleiben.",
		requestRecipients: "Mindestens ein Empfänger darf diese Anfrage nicht beantworten.",
		requestNobody: "Niemand darf diese Anfrage beantworten.",
		requestQuorum: "Diese Anfrage benötigt mehr Antworten, als es Empfänger gibt.",
		requestSettled: "Diese Anfrage ist bereits abgeschlossen.",
		requestExpired: "Diese Anfrage ist abgelaufen.",
		requestNotReadable: "Diese Anfrage ist nicht mehr verfügbar.",
		requestInputInvalid: "Die Angaben zur Anfrage sind ungültig.",
		requestAnswerInvalid: "Die Antwort ist ungültig.",
		requestChooseAnswer: "Wähle eine der angebotenen Antworten.",
		notOffered:
			"Diese Person kann hier nicht hinzugefügt werden: Weise ihr zuerst eine Rolle an einem gemeinsamen Ort zu oder lade sie ein.",
		groupNotOffered:
			"Dieser synchronisierten Gruppe kann kein neuer Zugriff gewährt werden. Wähle einen anderen Empfänger.",
		markBelow: "Hier wurde bereits ein neuerer Wert gespeichert.",
		groupNotManaged: "Die Mitglieder dieser Gruppe werden von ihrer Verwaltung geändert, nicht hier.",
		ownersOnly: "Nur Eigentümer können das tun.",
		ownerNotRemoved: "Eigentümer können hier nicht entfernt werden.",
		personPluginManaged: "Diese Person wird von einem Plugin verwaltet.",
		personLocallyManaged: "Diese Person wird in Pi verwaltet.",
		machineOwnerStays:
			"Der Eigentümer dieses Rechners bleibt Eigentümer: Über den Eigentümer-Link meldet man sich als diese Person an.",
		fromAboveOnly: "Nur geerbte Dinge können hier deaktiviert oder aktiviert werden.",
		staysPrivate: "Dies bleibt privat, solange seine Agenten außerhalb davon eine Rolle haben.",
		ownerRow:
			"Die Rolle eines Eigentümers in Global ergibt sich aus seinem Eigentümerstatus: Sie kann hier nicht geändert werden.",
		roleUnknown: "Diese Rolle wird hier nicht angeboten.",
		noRoleThere: "Diese Person hat hier keine Rolle: Gib ihr zuerst eine.",
		linkNotShown:
			"Wen dieser Link gebracht hat, lässt sich gerade nicht zeigen (jemand meldet sich noch damit an, oder sein Ding ist weg): widerrufe ihn, ohne Personen zu entfernen.",
		leafHoldsNoWorkspaces: "Dies kann keine Arbeitsbereiche enthalten.",
		appliesOnlyBelow:
			"Dies gilt nur für Arbeitsbereiche, die darunter erstellt werden, und dieser Ort enthält keine.",
		mayNotMake: "Du darfst dies hier nicht erstellen.",
		makePeopleOnly: "Nur Personen erstellen dies: Frag eine Person.",
		makeAgentsNoUse: "Agenten können diese Art nicht verwenden und erstellen sie daher nicht.",
		needsViewer: "Dafür ist hier die Rolle Betrachter erforderlich.",
		needsParticipant: "Dafür ist hier die Rolle Teilnehmer erforderlich.",
		needsEditor: "Dafür ist hier die Rolle Bearbeiter erforderlich.",
		needsAdmin: "Dafür ist hier die Rolle Admin erforderlich.",
		makePrivateNeedsAdmin: "Agenten machen dies nur dort privat, wo sie Admin sind.",
		elevationEnded: "Wähle einen Endzeitpunkt in der Zukunft.",
		oneHere: "Dieser Ort hat bereits eines: Bearbeite es.",
		notWorkspaceBelow: "Dies ist kein untergeordneter Arbeitsbereich.",
		stillMaking: "Dies wird noch eingerichtet. Versuche es gleich erneut.",
		restoreFromNearest:
			"Stelle dies vom nächsten übergeordneten Arbeitsbereich wieder her, der nicht archiviert ist.",
		mayNotMove:
			"Zum Verschieben benötigst du das Recht Verschieben hier und am bisherigen Ort sowie die Rolle Admin dafür.",
		mayNotMoveWorkspace:
			"Zum Verschieben benötigst du das Recht Verschieben am bisherigen und am neuen Ort sowie die Rolle Admin dafür.",
		notMovedHere: "Diese Art von Arbeitsbereich kann nicht hierher verschoben werden.",
		moveIntoItself:
			"Ein Arbeitsbereich kann nicht in sich selbst oder in einen untergeordneten Arbeitsbereich verschoben werden.",
		makeRefused: "Dies konnte nicht erstellt werden: Inzwischen hat sich etwas geändert. Versuche es erneut.",
		keptArchived: "Dies ist archiviert. Stelle es wieder her, um es erneut zu verwenden.",
		fixedStays: "Dies gehört zu seinem Arbeitsbereich: Es kann nicht entfernt oder verschoben werden.",
		keptStaysPi: (file: string) =>
			`In der Datei ${file} dieses Pi festgelegt. Bearbeite die Datei, um es zu ändern oder zu entfernen.`,
		keptStaysAdmin: (file: string) => `Vom Administrator dieses Rechners in ${file} festgelegt.`,
		keptStaysOrganization: (file: string) => `Von deiner Organisation in ${file} festgelegt.`,
		staleConfig: "Die Konfigurationsdatei hat sich inzwischen geändert: Der neuere Stand gilt.",
		keptOtherwise: "Ein anderes Ding hat diese Kennung bereits: Es wird nicht aus dieser Datei übernommen.",
		keptChanged: "Dies wird nicht mehr aus dieser Datei übernommen.",
		requirementLost:
			"Dies konnte nicht erstellt werden: Eine Voraussetzung steht dir nicht mehr zur Verfügung. Versuche es erneut.",
		aThing: "Ein Ding",
		workspaces: "Arbeitsbereiche",
		root: "Global",
		anAgent: "ein Agent",
		groupOutsideSubtree:
			"Diese Gruppe gehört zu einem anderen Arbeitsbereich: Sie kann nur dort und darunter verwendet werden.",
		notHere: "Dies ist nicht hier.",
		close: "Schließen",
		policyNoMake: (by: string) =>
			by === "organization"
				? "Die Richtlinie deiner Organisation erlaubt nicht, dies zu erstellen."
				: "Die Geräterichtlinie erlaubt nicht, dies zu erstellen.",
		policyNotListed: (by: string) =>
			by === "organization"
				? "Die Richtlinie deiner Organisation erlaubt nur, was ihre Dateien aufführen."
				: "Die Geräterichtlinie erlaubt nur, was ihre Dateien aufführen.",
		policyNotAllowed: (by: string) =>
			by === "organization"
				? "Von der Richtlinie deiner Organisation nicht erlaubt"
				: "Von der Geräterichtlinie nicht erlaubt",
		policyBeingChecked: "Wird geprüft",
		policyInvalid: (by: string) =>
			by === "organization"
				? "Die Richtlinie deiner Organisation dafür kann nicht angewendet werden, daher ist es nicht verfügbar."
				: "Die Geräterichtlinie dafür kann nicht angewendet werden, daher ist es nicht verfügbar.",
		policyGone: "Dies gibt es nicht mehr.",
		policyUnregistered: "Nicht verfügbar, solange sein Plugin nicht geladen ist.",
		policyLocked: (by: string) =>
			by === "pi"
				? "In pi.json festgelegt"
				: by === "organization"
					? "Von der Richtlinie deiner Organisation festgelegt"
					: "Von der Geräterichtlinie festgelegt",
		policyUnavailable: "Die Richtlinie ist noch nicht angewendet. Versuche es gleich erneut.",
		policyNotAppliedHere: "Hier nicht angewendet",
		policyBeingApplied: "Wird angewendet",
		policyNotApplied: (by: string) =>
			by === "pi"
				? "pi.json kann nicht angewendet werden"
				: by === "organization"
					? "Die Richtlinie deiner Organisation kann nicht angewendet werden"
					: "Die Geräterichtlinie kann nicht angewendet werden",
		policyLayerUnreadable: (by: string) =>
			by === "organization"
				? "Die Richtlinie deiner Organisation kann nicht gelesen werden: Was sie einschränkt, ist nicht verfügbar."
				: "Die Geräterichtlinie kann nicht gelesen werden: Was sie einschränkt, ist nicht verfügbar.",
		policyBadMatcher: "Keine Webadresse mit Host: Die Art ist nicht verfügbar.",
		policyWorkspaceKind: "Arten von Arbeitsbereichen können nicht eingeschränkt werden.",
		policyNotRestrictable: "Diese Art kann nicht eingeschränkt werden.",
		policyValueNotSeeded: "Werte und Sperren gibt es nur für eine Art, von der Pi genau ein Ding führt.",
		policyNoSuchField: "Diese Art hat kein solches Feld.",
		policyFieldInvalid: "Kein gültiger Wert für dieses Feld.",
		policyNoLock: "Diese Art akzeptiert Werte, aber keine Sperre.",
		policyNotAThing: 'Kein Name eines Dings: Schreibe "<kind>:<key>" oder "<kind>".',
		policyFieldOverridden: (by: string): string =>
			by === "admin"
				? "Stattdessen von der Geräterichtlinie festgelegt."
				: by === "organization"
					? "Stattdessen von der Richtlinie deiner Organisation festgelegt."
					: "Stattdessen in pi.json festgelegt.",
		policyPushUnanswered: "Die Übernahme wurde nicht abgeschlossen.",
		policyPushFailed: "Die Übernahme ist fehlgeschlagen. Sie wird erneut versucht.",
		policyLockWaiting: (seed: string): string => `Wartet auf ${seed}`,
		policyLockFieldFailed: (field: string): string => `${field} kann nicht angewendet werden`,
		policyLockNotHeld: "Der Speicher enthält den gesperrten Wert nicht.",
		policyLockFailed: "Es konnte nicht angewendet werden.",
		policyNeedsRuns: (field: string): string =>
			`Bei dieser Art lässt sich nur das Erstellen verhindern: nichts zu ${field === "deny" ? "verbieten" : "erlauben"}, daher ist sie nicht verfügbar.`,
		policyKept: (by: string) =>
			by === "pi"
				? "Von pi.json verwaltet."
				: by === "organization"
					? "Von der Richtlinie deiner Organisation verwaltet."
					: "Von der Geräterichtlinie verwaltet.",
		policyKeptInside: (by: string) =>
			by === "pi"
				? "Etwas darin wird von pi.json verwaltet: Verschiebe es zuerst hinaus."
				: by === "organization"
					? "Etwas darin wird von der Richtlinie deiner Organisation verwaltet: Verschiebe es zuerst hinaus."
					: "Etwas darin wird von der Geräterichtlinie verwaltet: Verschiebe es zuerst hinaus.",
		renameFailed: (why: string) => `Das hat nicht funktioniert: ${why}`,
		textTooLong: "Der Text wäre länger als erlaubt.",
		textUnconfirmed:
			"Bearbeitungen, die gemacht wurden, während diese Seite lange inaktiv war, konnten nicht bestätigt werden und wurden nicht übernommen.",
		textSplitsCharacter: "Eine Ersetzung würde ein Zeichen teilen.",
		textMoved: "Der Text wurde inzwischen neu geordnet: Versuche es erneut.",
		textAgent: "Agent",
		textNotFound: "Der zu ersetzende Text steht nicht im Text.",
		textNotUnique: "Der zu ersetzende Text steht mehrmals im Text.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
