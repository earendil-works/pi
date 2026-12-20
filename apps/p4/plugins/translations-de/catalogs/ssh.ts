// German catalog for pi.ssh.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/ssh";

export const catalog = {
	namespace: "pi.ssh",
	locale: "de",
	messages: {
		sshHost: "SSH-Host",
		tickEdit: "Bearbeiten",
		connection: "Verbindung",
		connectionAndSignIn: "Verbindung und Anmeldung",
		host: "Host",
		hostHint: "Ein Hostname oder eine Adresse.",
		hostHintOwner: "Ein Hostname, eine Adresse oder ein Alias aus ~/.ssh/config dieses Rechners.",
		aliases: "Aus ~/.ssh/config",
		port: "Port",
		missingHost: "Gib einen Hostnamen oder eine Adresse ein.",
		invalidPort: "Gib einen Port von 1 bis 65535 ein oder lass das Feld leer.",
		user: "Benutzer",
		signIn: "Wie Pi sich anmeldet",
		signInPassword: "Passwort",
		signInManaged: "Pis Schlüssel",
		signInPasted: "Privaten Schlüssel einfügen",
		signInSystem: "SSH-Einstellungen dieses Rechners",
		password: "Passwort",
		passwordSaved: "Passwort gespeichert.",
		passwordEntered: "Passwort eingegeben: es wird beim Speichern hinterlegt.",
		passwordHint: "In Pis Tresor gespeichert; wird nie wieder angezeigt.",
		replacePassword: "Passwort ersetzen",
		publicKey: "Öffentlicher Schlüssel",
		copied: "Kopiert",
		publicKeyHint: "Füge ihn auf dem Host zu ~/.ssh/authorized_keys hinzu, etwa mit diesem Befehl dort:",
		install: "Mit dem Passwort installieren",
		installHint:
			"Pi meldet sich einmal mit dem Passwort an und fügt seinen Schlüssel zu ~/.ssh/authorized_keys hinzu. Das Passwort wird nicht gespeichert.",
		privateKey: "Privater Schlüssel",
		privateKeyHint: "OpenSSH oder PEM. In Pis Tresor gespeichert; wird nie wieder angezeigt.",
		passphrase: "Passphrase (falls der Schlüssel eine hat)",
		replaceKey: "Schlüssel ersetzen",
		keyFacts: (type: string, fingerprint: string) => `${type} · ${fingerprint}`,
		identityFile: "Identitätsdatei",
		identityFileHint:
			"Eine Datei mit einem privaten Schlüssel auf diesem Rechner; leer: die Standardwerte von ssh, der Agent und ~/.ssh/config.",
		hostKey: "Hostschlüssel",
		noHostKeyYet: "Noch kein vertrauenswürdiger Hostschlüssel: Beim Verbindungstest wird danach gefragt.",
		checkAgain: "Erneut prüfen",
		status: "Status",
		ready: "Bereit",
		unavailable: "Nicht verfügbar",
		test: "Verbindung testen",
		testing: "Test läuft…",
		stepReach: "Host erreichen",
		stepHostKey: "Hostschlüssel",
		stepSignIn: "Anmelden",
		stepPi: "Pi auf dem Host",
		factAddress: "Adresse",
		factVia: "Über",
		factSystem: "System",
		factHome: "Benutzerordner",
		factRoundTrip: "Antwortzeit",
		addressPort: (address: string, port: string) => `${address}, Port ${port}`,
		milliseconds: (ms: string) => `${ms} ms`,
		trust: "Diesem Schlüssel vertrauen",
		trustNew: "Dem neuen Schlüssel vertrauen",
		keyNew: "Erster Kontakt. Vergleiche diesen Fingerabdruck mit dem des Hosts, bevor du ihm vertraust:",
		keyKnown: "Erster Kontakt für Pi; der Schlüssel stimmt mit ~/.ssh/known_hosts überein:",
		keyTrusted: "Stimmt mit dem vertrauenswürdigen Schlüssel überein.",
		keyChanged: (trusted: string, presented: string) =>
			`Der Hostschlüssel hat sich geändert: Pi vertraut ${trusted}, der Host zeigt jetzt ${presented}. Dies könnte ein Angriff sein; vertraue dem neuen Schlüssel nur, wenn du weißt, warum er sich geändert hat.`,
		save: "Speichern",
		cancel: "Abbrechen",
		testFirst: "Teste zuerst die Verbindung.",
		saveAnyway: "Trotzdem speichern",
		saveAnywayHint:
			"Der Test war nicht erfolgreich. Speichere trotzdem, um einen derzeit nicht erreichbaren Host hinzuzufügen.",
		installAtTest:
			"Pis Schlüssel wird beim Verbindungstest mit dem Passwort eingerichtet: teste vor dem Speichern, oder schalte das Einrichten aus.",
		draftUnavailable: "Verbindung testen ist dir hier nicht möglich.",
		nameFrom: (user: string, host: string) => `${user}@${host}`,
		scanAgain: "Der Host hat sich geändert: Teste die Verbindung und bestätige seinen Schlüssel vor dem Speichern.",
		noMake: "Du darfst hier keine SSH-Hosts hinzufügen.",
		noEdit: "Du darfst diesen SSH-Host nicht ändern.",
		systemOwnerOnly:
			"Nur ein Eigentümer darf die SSH-Einstellungen dieses Rechners verwenden; wähle eine andere Art, dich anzumelden.",
		noPasswordHere:
			"Dieser Server kann sich nicht mit einem Passwort anmelden (OpenSSH unter Windows hält keine Master-Verbindungen).",
		notAgent: "Nur der Agent einer Sitzung, der auf diesem Rechner arbeitet, darf sich mit ihm verbinden.",
		staleHandle:
			"Dieser geheime Wert ist nicht mehr verfügbar (er wurde verwendet oder ist abgelaufen). Gib ihn erneut ein.",
		badKey: "Dies ist kein privater Schlüssel, den Pi verwenden kann, oder die Passphrase ist falsch.",
		noSuchHost: "Host nicht gefunden: Prüfe den Hostnamen.",
		refused:
			"Der Host hat die Verbindung abgelehnt: Prüfe den Port und ob SSH (Entfernte Anmeldung auf dem Mac) dort aktiviert ist.",
		timedOut:
			"Der Host hat nicht rechtzeitig geantwortet: Prüfe, ob er eingeschaltet und von diesem Rechner erreichbar ist.",
		unreachable: "Der Host ist von diesem Rechner nicht erreichbar: Prüfe das Netzwerk und den Hostnamen.",
		throughProxy: "Über einen Proxy erreicht: Beim Anmelden geprüft.",
		hostKeyUnknown: "Der Hostschlüssel ist noch nicht vertrauenswürdig: Teste die Verbindung und bestätige ihn.",
		hostKeyChanged:
			"Der Hostschlüssel hat sich seit der Bestätigung geändert: Teste die Verbindung und vertraue dem neuen Schlüssel nur, wenn du weißt, warum er sich geändert hat.",
		signInRefused: (methods: string) =>
			`Anmelden beim Host ist fehlgeschlagen: Prüfe den Benutzer und das Passwort oder den Schlüssel. Der Host bietet an: ${methods}.`,
		noDaemon: (system: string) =>
			`Pi kann auf dem System dieses Hosts (${system}) nicht laufen: Dieses Pi hat keinen passenden pi-env-Daemon.`,
		noAgent:
			"ssh-agent ist auf diesem Rechner nicht verfügbar, wird aber für einen Schlüssel benötigt: Installiere den ssh-agent von OpenSSH oder melde dich mit einem Passwort an.",
		connectFailed: "Die Verbindung zum Host ist fehlgeschlagen: Die Details enthalten die Meldung von ssh.",
		backgrounded: "ssh wechselte in den Hintergrund, statt die Verbindung zu halten: Teste erneut.",
		needsJump:
			"Die SSH-Einstellungen dieses Rechners erreichen den Host über einen Jump-Host oder Proxy: Nur ein Eigentümer darf das verwenden und sich dabei mit den SSH-Einstellungen dieses Rechners anmelden.",
		credentialsAgain:
			"Ein neuer Host, Port oder Hostschlüssel erfordert das Passwort oder den Schlüssel erneut: Gib es bei der Änderung ein.",
		savedElsewhere:
			"Das gespeicherte Passwort oder der gespeicherte Schlüssel wird nur am gespeicherten Host und Port getestet: Speichere die neue Adresse mit einem neuen Passwort oder Schlüssel oder gib einen zum Testen ein.",
		tooManyStaged: "Zu viele geheime Werte warten: Erstelle oder speichere zuerst etwas oder warte ein paar Minuten.",
		refusedBefore:
			"Anmelden beim Host auf diese Weise ist schon einmal fehlgeschlagen: Pi versucht es erst wieder, wenn sich Passwort, Schlüssel oder Adresse ändern.",
		details: "Details",
		duplicateKeyType:
			"Zwei vertrauenswürdige Schlüssel desselben Typs: Bestätige die Schlüssel, die der Host jetzt präsentiert.",
		testTimedOut: "Der Test hat zu lange gedauert und wurde angehalten: Teste erneut.",
		notOnWindows:
			"SSH-Hosts sind unter Windows noch nicht verfügbar: Pi Roam on Windows is in progress (ERNDL-1059).",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
