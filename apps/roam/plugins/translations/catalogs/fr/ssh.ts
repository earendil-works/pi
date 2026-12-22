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
		passwordEntered: "Mot de passe saisi. Pi le conserve à l’enregistrement.",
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
			"Un fichier de clé privée sur cette machine. Laissez vide pour utiliser les valeurs par défaut de ssh, ssh-agent et ~/.ssh/config.",
		hostKey: "Clé d’hôte",
		noHostKeyYet:
			"Aucune clé d’hôte de confiance pour l’instant. Testez la connexion pour voir la clé de l’hôte et lui faire confiance.",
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
		keyNew:
			"Pi ne s’est encore jamais connecté à cet hôte. Comparez cette empreinte avec celle de l’hôte avant de lui faire confiance :",
		keyKnown: "Pi ne s’est encore jamais connecté à cet hôte, mais la clé correspond à votre ~/.ssh/known_hosts :",
		keyTrusted: "Correspond à la clé de confiance.",
		keyChanged: (trusted: string, presented: string) =>
			`La clé d’hôte a changé : Pi fait confiance à ${trusted}, l’hôte présente maintenant ${presented}. Il peut s’agir d’une attaque ; ne faites confiance à la nouvelle clé que si vous savez pourquoi elle a changé.`,
		save: "Enregistrer",
		cancel: "Annuler",
		testFirst: "Testez d’abord la connexion.",
		saveAnyway: "Enregistrer quand même",
		saveAnywayHint: "Le test a échoué. Enregistrez quand même pour ajouter un hôte actuellement hors ligne.",
		installAtTest:
			"Pi installe sa clé avec le mot de passe lorsque vous testez la connexion. Testez avant d’enregistrer, ou désactivez « L’installer avec le mot de passe ».",
		draftUnavailable: "Le test de connexion ne vous est pas accessible ici.",
		nameFrom: (user: string, host: string) => `${user}@${host}`,
		scanAgain: "L’hôte a changé : testez la connexion et faites confiance à sa clé avant d’enregistrer.",
		noMake: "Vous ne pouvez pas ajouter d’hôtes SSH ici.",
		noEdit: "Vous ne pouvez pas modifier cet hôte SSH.",
		systemOwnerOnly:
			"Seul un propriétaire peut utiliser la configuration SSH de cette machine ; choisissez une autre méthode d’authentification.",
		noPasswordHere:
			"Pi ne peut pas s’authentifier par mot de passe sous Windows. Choisissez une autre méthode d’authentification.",
		notAgent: "Seul l’agent d’une session qui travaille sur cette machine peut s’y connecter.",
		staleHandle: "Ce mot de passe ou cette clé n’est plus disponible. Saisissez-le à nouveau.",
		badKey: "Ce n’est pas une clé privée utilisable par Pi, ou la phrase secrète est incorrecte.",
		noSuchHost: "Hôte introuvable : vérifiez le nom d’hôte.",
		refused:
			"L’hôte a refusé la connexion : vérifiez le port, et que SSH (Session à distance sur un Mac) y est activé.",
		timedOut: "L’hôte n’a pas répondu à temps : vérifiez qu’il est allumé et joignable depuis cette machine.",
		unreachable: "L’hôte est injoignable depuis cette machine : vérifiez le réseau et le nom d’hôte.",
		throughProxy: "Joint via un proxy. L’authentification vérifie la connexion.",
		hostKeyUnknown: "La clé de l’hôte n’est pas encore de confiance : testez la connexion et faites-lui confiance.",
		hostKeyChanged:
			"La clé de l’hôte a changé depuis qu’on lui a fait confiance : testez la connexion, et ne faites confiance à la nouvelle clé que si vous savez pourquoi elle a changé.",
		signInRefused: (methods: string) =>
			`L’authentification auprès de l’hôte a échoué : vérifiez l’utilisateur et le mot de passe ou la clé. L’hôte propose : ${methods}.`,
		noDaemon: (system: string) => `Pi ne peut pas s’exécuter sur le système de cet hôte (${system}).`,
		noAgent:
			"ssh-agent n’est pas disponible sur cette machine, et une clé en a besoin : installez le ssh-agent d’OpenSSH, ou authentifiez-vous par mot de passe.",
		connectFailed: "Impossible de se connecter à l’hôte. Les détails indiquent ce que ssh a signalé.",
		backgrounded: "ssh n’a pas gardé la connexion ouverte. Testez à nouveau.",
		needsJump:
			"Cet hôte est joint via un hôte de rebond ou un proxy. Seul un propriétaire peut s’y connecter, en s’authentifiant avec « Configuration SSH de cette machine ».",
		credentialsAgain:
			"Vous avez modifié l’hôte, le port ou la clé d’hôte. Saisissez à nouveau le mot de passe ou la clé.",
		savedElsewhere:
			"Le mot de passe ou la clé enregistrés ne servent qu’avec l’hôte, le port et la clé d’hôte enregistrés. Saisissez-les à nouveau pour tester cette modification.",
		tooManyStaged:
			"Trop de mots de passe et de clés attendent d’être enregistrés. Enregistrez d’abord, ou réessayez dans quelques minutes.",
		refusedBefore:
			"L’authentification auprès de l’hôte par cette méthode a déjà échoué : Pi ne réessaiera pas tant que le mot de passe, la clé ou l’adresse n’aura pas changé.",
		details: "Détails",
		duplicateKeyType:
			"Pi fait confiance à deux clés du même type pour cet hôte. Testez la connexion et faites confiance aux clés que l’hôte présente maintenant.",
		testTimedOut: "Le test a pris trop de temps et a été arrêté : testez à nouveau.",
		notOnWindows: "Les hôtes SSH ne sont pas encore disponibles sous Windows.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
