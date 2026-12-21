// French catalog for pi.ssh.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/ssh";

export const catalog = {
	namespace: "pi.ssh",
	locale: "fr",
	messages: {
		sshHost: "Hôte SSH",
		tickEdit: "Modifier",
		connection: "Connexion",
		connectionAndSignIn: "Connexion et authentification",
		host: "Hôte",
		hostHint: "Un nom d’hôte ou une adresse.",
		hostHintOwner: "Un nom d’hôte, une adresse ou un alias du fichier ~/.ssh/config de cette machine.",
		port: "Port",
		missingHost: "Saisissez un nom d’hôte ou une adresse.",
		invalidPort: "Saisissez un port entre 1 et 65535, ou laissez le champ vide.",
		user: "Utilisateur",
		signIn: "Comment Pi s’authentifie",
		signInPassword: "Mot de passe",
		signInManaged: "Clé de Pi",
		signInPasted: "Coller une clé privée",
		signInSystem: "Configuration SSH de cette machine",
		password: "Mot de passe",
		passwordSaved: "Mot de passe enregistré.",
		passwordEntered: "Mot de passe saisi : il est conservé à l’enregistrement.",
		passwordHint: "Conservé dans le coffre de Pi ; plus jamais affiché.",
		replacePassword: "Remplacer le mot de passe",
		publicKey: "Clé publique",
		copied: "Copié",
		publicKeyHint: "Ajoutez-la à ~/.ssh/authorized_keys sur l’hôte, par exemple avec cette commande sur celui-ci :",
		install: "L’installer avec le mot de passe",
		installHint:
			"Pi s’authentifie une fois avec le mot de passe et ajoute sa clé à ~/.ssh/authorized_keys. Le mot de passe n’est pas conservé.",
		privateKey: "Clé privée",
		privateKeyHint: "OpenSSH ou PEM. Conservée dans le coffre de Pi ; plus jamais affichée.",
		passphrase: "Phrase secrète (si la clé en a une)",
		replaceKey: "Remplacer la clé",
		keyFacts: (type: string, fingerprint: string) => `${type} · ${fingerprint}`,
		identityFile: "Fichier d’identité",
		identityFileHint:
			"Un fichier de clé privée sur cette machine ; vide : les valeurs par défaut de ssh, l’agent et ~/.ssh/config.",
		hostKey: "Clé d’hôte",
		noHostKeyYet: "Aucune clé d’hôte de confiance pour l’instant : « Tester la connexion » la demande.",
		checkAgain: "Vérifier à nouveau",
		status: "État",
		ready: "Prêt",
		unavailable: "Indisponible",
		test: "Tester la connexion",
		testing: "Test en cours…",
		stepReach: "Joindre l’hôte",
		stepHostKey: "Clé d’hôte",
		stepSignIn: "Authentification",
		stepPi: "Pi sur l’hôte",
		factAddress: "Adresse",
		factSystem: "Système",
		factHome: "Dossier personnel",
		factRoundTrip: "Aller-retour",
		addressPort: (address: string, port: string) => `${address}, port ${port}`,
		milliseconds: (ms: string) => `${ms} ms`,
		trust: "Faire confiance à cette clé",
		trustNew: "Faire confiance à la nouvelle clé",
		keyNew: "Premier contact. Comparez cette empreinte avec celle de l’hôte avant de lui faire confiance :",
		keyKnown: "Premier contact pour Pi ; la clé correspond à votre ~/.ssh/known_hosts :",
		keyTrusted: "Correspond à la clé de confiance.",
		keyChanged: (trusted: string, presented: string) =>
			`La clé d’hôte a changé : Pi fait confiance à ${trusted}, l’hôte présente maintenant ${presented}. Il peut s’agir d’une attaque ; ne faites confiance à la nouvelle clé que si vous savez pourquoi elle a changé.`,
		save: "Enregistrer",
		cancel: "Annuler",
		testFirst: "Testez d’abord la connexion.",
		saveAnyway: "Enregistrer quand même",
		saveAnywayHint: "Le test a échoué. Enregistrez quand même pour ajouter un hôte actuellement hors ligne.",
		installAtTest:
			"La clé de Pi est installée avec le mot de passe lors du test de connexion : testez avant d’enregistrer, ou désactivez l’installation.",
		draftUnavailable: "Le test de connexion ne vous est pas accessible ici.",
		nameFrom: (user: string, host: string) => `${user}@${host}`,
		scanAgain: "L’hôte a changé : testez la connexion et faites confiance à sa clé avant d’enregistrer.",
		noMake: "Vous ne pouvez pas ajouter d’hôtes SSH ici.",
		noEdit: "Vous ne pouvez pas modifier cet hôte SSH.",
		systemOwnerOnly:
			"Seul un propriétaire peut utiliser la configuration SSH de cette machine ; choisissez une autre méthode d’authentification.",
		noPasswordHere:
			"Ce serveur ne peut pas s’authentifier par mot de passe (OpenSSH sous Windows ne conserve pas de connexions maîtres).",
		notAgent: "Seul l’agent d’une session qui travaille sur cette machine peut s’y connecter.",
		staleHandle:
			"Ce secret n’est plus disponible (il a été utilisé ou a attendu trop longtemps). Saisissez-le à nouveau.",
		badKey: "Ce n’est pas une clé privée utilisable par Pi, ou la phrase secrète est incorrecte.",
		noSuchHost: "Hôte introuvable : vérifiez le nom d’hôte.",
		refused:
			"L’hôte a refusé la connexion : vérifiez le port, et que SSH (Session à distance sur un Mac) y est activé.",
		timedOut: "L’hôte n’a pas répondu à temps : vérifiez qu’il est allumé et joignable depuis cette machine.",
		unreachable: "L’hôte est injoignable depuis cette machine : vérifiez le réseau et le nom d’hôte.",
		throughProxy: "Joint via un proxy : vérifié lors de l’authentification.",
		hostKeyUnknown: "La clé de l’hôte n’est pas encore de confiance : testez la connexion et faites-lui confiance.",
		hostKeyChanged:
			"La clé de l’hôte a changé depuis qu’on lui a fait confiance : testez la connexion, et ne faites confiance à la nouvelle clé que si vous savez pourquoi elle a changé.",
		signInRefused: (methods: string) =>
			`L’authentification auprès de l’hôte a échoué : vérifiez l’utilisateur et le mot de passe ou la clé. L’hôte propose : ${methods}.`,
		noDaemon: (system: string) =>
			`Pi ne peut pas s’exécuter sur le système de cet hôte (${system}) : ce Pi n’a pas de daemon pi-env pour celui-ci.`,
		noAgent:
			"ssh-agent n’est pas disponible sur cette machine, et une clé en a besoin : installez le ssh-agent d’OpenSSH, ou authentifiez-vous par mot de passe.",
		connectFailed: "Impossible de se connecter à l’hôte : les détails indiquent ce que ssh a signalé.",
		backgrounded: "ssh est passé en arrière-plan au lieu de garder la connexion : testez à nouveau.",
		needsJump:
			"La configuration SSH de cette machine joint l’hôte via un hôte de rebond ou un proxy : seul un propriétaire peut l’utiliser, en s’authentifiant avec la configuration SSH de cette machine.",
		credentialsAgain:
			"Un nouvel hôte, port ou clé d’hôte exige à nouveau le mot de passe ou la clé : saisissez-le avec la modification.",
		savedElsewhere:
			"Le mot de passe ou la clé enregistrés ne sont testés qu’avec l’hôte et le port enregistrés : enregistrez la nouvelle adresse avec un nouveau mot de passe ou une nouvelle clé, ou saisissez-en un pour tester.",
		tooManyStaged: "Trop de secrets sont en attente : créez ou enregistrez d’abord, ou patientez quelques minutes.",
		refusedBefore:
			"L’authentification auprès de l’hôte par cette méthode a déjà échoué : Pi ne réessaiera pas tant que le mot de passe, la clé ou l’adresse n’aura pas changé.",
		details: "Détails",
		duplicateKeyType:
			"Deux clés de confiance du même type : faites confiance aux clés que l’hôte présente maintenant.",
		testTimedOut: "Le test a pris trop de temps et a été arrêté : testez à nouveau.",
		notOnWindows:
			"Les hôtes SSH ne sont pas encore disponibles sous Windows : Pi Roam pour Windows est en cours de développement (ERNDL-1059).",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
