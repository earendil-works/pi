// German catalog for pi.ssh.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/ssh";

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
		passwordEntered: "Passwort eingegeben. Pi hinterlegt es beim Speichern.",
		passwordHint: "In Pis Tresor gespeichert; wird nie wieder angezeigt.",
		replacePassword: "Passwort ersetzen",
		publicKey: "Öffentlicher Schlüssel",
		copied: "Kopiert",
		publicKeyHint: "Füge ihn auf dem Host zu ~/.ssh/authorized_keys hinzu, etwa mit diesem Befehl dort:",
		install: "Mit dem Passwort einrichten",
		installHint:
			"Pi meldet sich einmal mit dem Passwort an und fügt seinen Schlüssel zu ~/.ssh/authorized_keys hinzu. Das Passwort wird nicht gespeichert.",
		privateKey: "Privater Schlüssel",
		privateKeyHint: "OpenSSH oder PEM. In Pis Tresor gespeichert; wird nie wieder angezeigt.",
		passphrase: "Passphrase (falls der Schlüssel eine hat)",
		replaceKey: "Schlüssel ersetzen",
		keyFacts: (type: string, fingerprint: string) => `${type} · ${fingerprint}`,
		identityFile: "Identitätsdatei",
		identityFileHint:
			"Eine Datei mit einem privaten Schlüssel auf diesem Rechner. Lass sie leer, um die Standardwerte von ssh, ssh-agent und ~/.ssh/config zu verwenden.",
		hostKey: "Hostschlüssel",
		noHostKeyYet:
			"Noch keinem Hostschlüssel vertraut. Teste die Verbindung, um den Schlüssel des Hosts zu sehen und ihm zu vertrauen.",
		checkAgain: "Erneut prüfen",
		status: "Status",
		ready: "Bereit",
		unavailable: "Nicht verfügbar",
		test: "Verbindung testen",
		testing: "Wird getestet…",
		stepReach: "Host erreichen",
		stepHostKey: "Hostschlüssel",
		stepSignIn: "Anmelden",
		stepPi: "Pi auf dem Host",
		factAddress: "Adresse",
		factSystem: "System",
		factHome: "Benutzerordner",
		factRoundTrip: "Antwortzeit",
		addressPort: (address: string, port: string) => `${address}, Port ${port}`,
		milliseconds: (ms: string) => `${ms} ms`,
		trust: "Diesem Schlüssel vertrauen",
		trustNew: "Dem neuen Schlüssel vertrauen",
		keyNew:
			"Pi hat sich noch nie mit diesem Host verbunden. Vergleiche diesen Fingerabdruck mit dem des Hosts, bevor du ihm vertraust:",
		keyKnown:
			"Pi hat sich noch nie mit diesem Host verbunden, aber der Schlüssel stimmt mit deiner ~/.ssh/known_hosts überein:",
		keyTrusted: "Stimmt mit dem Schlüssel überein, dem Pi vertraut.",
		keyChanged: (trusted: string, presented: string) =>
			`Der Hostschlüssel hat sich geändert: Pi vertraut ${trusted}, der Host legt jetzt ${presented} vor. Dies könnte ein Angriff sein; vertraue dem neuen Schlüssel nur, wenn du weißt, warum er sich geändert hat.`,
		save: "Speichern",
		cancel: "Abbrechen",
		testFirst: "Teste zuerst die Verbindung.",
		saveAnyway: "Trotzdem speichern",
		saveAnywayHint:
			"Der Test war nicht erfolgreich. Speichere trotzdem, um einen derzeit nicht erreichbaren Host hinzuzufügen.",
		installAtTest:
			"Pi richtet seinen Schlüssel mit dem Passwort ein, wenn du die Verbindung testest. Teste vor dem Speichern oder schalte „Mit dem Passwort einrichten“ aus.",
		draftUnavailable: "„Verbindung testen“ steht dir hier nicht zur Verfügung.",
		nameFrom: (user: string, host: string) => `${user}@${host}`,
		scanAgain: "Der Host hat sich geändert: Teste die Verbindung und vertraue seinem Schlüssel vor dem Speichern.",
		noMake: "Du darfst hier keine SSH-Hosts hinzufügen.",
		noEdit: "Du darfst diesen SSH-Host nicht ändern.",
		systemOwnerOnly:
			"Nur ein Eigentümer darf die SSH-Einstellungen dieses Rechners verwenden; wähle eine andere Art, dich anzumelden.",
		noPasswordHere:
			"Pi kann sich unter Windows nicht mit einem Passwort anmelden. Wähle eine andere Art, dich anzumelden.",
		notAgent: "Nur der Agent einer Sitzung, der auf diesem Rechner arbeitet, darf sich mit ihm verbinden.",
		staleHandle: "Dieses Passwort oder dieser Schlüssel ist nicht mehr verfügbar. Gib es erneut ein.",
		badKey: "Dies ist kein privater Schlüssel, den Pi verwenden kann, oder die Passphrase ist falsch.",
		noSuchHost: "Host nicht gefunden: Prüfe den Hostnamen.",
		refused:
			"Der Host hat die Verbindung abgelehnt: Prüfe den Port und ob SSH (Entfernte Anmeldung auf dem Mac) dort aktiviert ist.",
		timedOut:
			"Der Host hat nicht rechtzeitig geantwortet: Prüfe, ob er eingeschaltet und von diesem Rechner erreichbar ist.",
		unreachable: "Der Host ist von diesem Rechner nicht erreichbar: Prüfe das Netzwerk und den Hostnamen.",
		throughProxy: "Über einen Proxy erreicht. Die Anmeldung prüft die Verbindung.",
		hostKeyUnknown: "Dem Hostschlüssel wird noch nicht vertraut: Teste die Verbindung und vertraue ihm.",
		hostKeyChanged:
			"Der Hostschlüssel hat sich geändert, seit ihm vertraut wurde: Teste die Verbindung und vertraue dem neuen Schlüssel nur, wenn du weißt, warum er sich geändert hat.",
		signInRefused: (methods: string) =>
			`Die Anmeldung beim Host ist fehlgeschlagen: Prüfe den Benutzer und das Passwort oder den Schlüssel. Der Host bietet an: ${methods}.`,
		noDaemon: (system: string) => `Pi kann auf dem System dieses Hosts (${system}) nicht laufen.`,
		noAgent:
			"ssh-agent ist auf diesem Rechner nicht verfügbar, wird aber für einen Schlüssel benötigt: Installiere den ssh-agent von OpenSSH oder melde dich mit einem Passwort an.",
		connectFailed: "Die Verbindung zum Host ist fehlgeschlagen. Die Details zeigen, was ssh gemeldet hat.",
		backgrounded: "ssh hat die Verbindung nicht offen gehalten. Teste erneut.",
		needsJump:
			"Dieser Host wird über einen Jump-Host oder Proxy erreicht. Nur ein Eigentümer kann sich mit ihm verbinden, angemeldet mit „SSH-Einstellungen dieses Rechners“.",
		credentialsAgain:
			"Du hast Host, Port oder Hostschlüssel geändert. Gib das Passwort oder den Schlüssel erneut ein.",
		savedElsewhere:
			"Das gespeicherte Passwort oder der gespeicherte Schlüssel wird nur mit dem gespeicherten Host, Port und Hostschlüssel verwendet. Gib es erneut ein, um diese Änderung zu testen.",
		tooManyStaged:
			"Zu viele Passwörter und Schlüssel warten darauf, gespeichert zu werden. Speichere zuerst oder versuche es in ein paar Minuten erneut.",
		refusedBefore:
			"Die Anmeldung beim Host auf diese Weise ist schon einmal fehlgeschlagen: Pi versucht es erst wieder, wenn sich Passwort, Schlüssel oder Adresse ändern.",
		details: "Details",
		duplicateKeyType:
			"Pi vertraut zwei Schlüsseln desselben Typs für diesen Host. Teste die Verbindung und vertraue den Schlüsseln, die der Host jetzt vorlegt.",
		testTimedOut: "Der Test hat zu lange gedauert und wurde abgebrochen: Teste erneut.",
		notOnWindows: "SSH-Hosts sind unter Windows noch nicht verfügbar.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
