// French catalog for pi.things.

import type { MessagesOf, thingsMessages as messages, Translation } from "@earendil-works/pi-roam/v1";

export const catalog = {
	namespace: "pi.things",
	locale: "fr",
	messages: {
		notGiven: "Vous n’avez pas accès à ceci ici.",
		notAvailable: "Non disponible",
		noView: "Aucune vue ne permet d’afficher ceci ici pour l’instant.",
		selectionUnknown: "Cette liste n’est pas disponible.",
		targetNamesTooMany: "Trop de noms demandés à la fois.",
		catchingUp: "Ceci vient d’être mis à jour. Réessayez dans un instant.",
		restoreInProgress:
			"Une restauration est en cours : Pi n’accepte aucune modification avant qu’elle soit terminée.",
		restoreUnderway: "Une restauration est déjà en cours.",
		restartToContinue: "Pi a été mis à jour pendant son exécution. Redémarrez Pi pour utiliser cette session.",
		unknownError: "Une erreur s’est produite.",
		versionNeeded: (title: string, version: string, owner: boolean) =>
			`Ceci nécessite une autre version de ${title}${version === "" ? "" : ` (la ${version} est installée)`}. ${owner ? "Mettez à jour" : "Demandez à un propriétaire de mettre à jour"} ${title} ou le plugin qui affiche ceci.`,
		versionNeededWithin: (title: string, owner: boolean) =>
			`${title} nécessite une autre version d’un plugin qu’il utilise. ${owner ? "Mettez à jour vos plugins." : "Demandez à un propriétaire de mettre à jour les plugins."}`,
		pluginMissing: (title: string, owner: boolean) =>
			`Ceci nécessite ${title}, qui n’est pas installé. ${owner ? "Installez-le pour utiliser ceci." : "Demandez à un propriétaire de l’installer."}`,
		pluginOff: (title: string, owner: boolean) =>
			`Ceci nécessite ${title}, qui est désactivé. ${owner ? "Activez-le pour utiliser ceci." : "Demandez à un propriétaire de l’activer."}`,
		notReachable: "Ceci n’est pas accessible depuis ici.",
		tickPresent: "Présent",
		tickRequest: "Demander",
		tickMake: "Créer",
		tickMove: "Déplacer",
		tickHide: "Désactiver",
		tickRename: "Renommer",
		tickShare: "Partager",
		tickSetHome: "Définir l’app de démarrage pour tout le monde",
		tickChange: "Gérer le groupe",
		requestPlaceUnavailable: "L’espace de travail n’est pas disponible.",
		requestAskerUnavailable: "La personne qui fait la demande n’est plus disponible.",
		requestSessionUnavailable: "La session qui fait la demande n’est plus disponible.",
		requestTypeUnavailable: "Ce type de demande n’est pas disponible.",
		requestLifetime: "La demande ne peut pas rester ouverte aussi longtemps.",
		requestRecipients: "Un ou plusieurs destinataires ne peuvent pas répondre à cette demande.",
		requestNobody: "Personne ne peut répondre à cette demande.",
		requestQuorum: "Cette demande nécessite plus de réponses qu’il n’y a de destinataires.",
		requestSettled: "Cette demande est déjà traitée.",
		requestExpired: "Cette demande a expiré.",
		requestNotReadable: "Cette demande n’est plus disponible.",
		requestInputInvalid: "Les données de la demande ne sont pas valides.",
		requestAnswerInvalid: "La réponse n’est pas valide.",
		requestChooseAnswer: "Choisissez l’une des réponses proposées.",
		notOffered:
			"Cette personne ne peut pas être ajoutée ici : donnez-lui d’abord un rôle dans un emplacement que vous partagez, ou invitez-la.",
		groupNotOffered:
			"Ce groupe de l’annuaire n’est pas disponible pour un nouvel accès. Choisissez un autre destinataire.",
		markBelow: "Une valeur plus récente a déjà été enregistrée ici.",
		groupNotManaged: "Les membres de ce groupe sont modifiés par son gestionnaire, pas ici.",
		ownersOnly: "Seul un propriétaire peut faire cela.",
		ownerNotRemoved: "Les propriétaires ne peuvent pas être retirés ici.",
		personPluginManaged: "Cette personne est gérée par un plugin.",
		personLocallyManaged: "Cette personne est gérée dans Pi.",
		machineOwnerStays:
			"Le propriétaire de ce Pi reste propriétaire : le lien du propriétaire permet de se connecter en son nom.",
		fromAboveOnly: "Seuls les éléments hérités peuvent être désactivés ou activés ici.",
		staysPrivate: "Ceci reste privé tant que ses agents ont un rôle à l’extérieur.",
		ownerRow:
			"Le rôle d’un propriétaire dans Global découle de son statut de propriétaire : il ne peut pas être modifié ici.",
		roleUnknown: "Ce rôle n’est pas proposé ici.",
		noRoleThere: "Cette personne n’a aucun rôle ici : attribuez-lui-en d’abord un.",
		linkNotShown:
			"Impossible d’afficher maintenant qui ce lien a fait venir (quelqu’un s’y connecte encore, ou son élément n’est plus là) : révoquez-le sans retirer personne.",
		leafHoldsNoWorkspaces: "Ceci ne contient aucun espace de travail.",
		appliesOnlyBelow:
			"Ceci ne s’applique qu’aux espaces de travail créés en dessous, et cet emplacement n’en contient aucun.",
		mayNotMake: "Vous ne pouvez pas le créer ici.",
		makePeopleOnly: "Seules les personnes peuvent créer ceci : demandez à quelqu’un.",
		makeAgentsNoUse: "Les agents ne peuvent pas utiliser ce type, ils ne le créent donc pas.",
		needsViewer: "Cela nécessite le rôle Lecteur ici.",
		needsParticipant: "Cela nécessite le rôle Participant ici.",
		needsEditor: "Cela nécessite le rôle Éditeur ici.",
		needsAdmin: "Cela nécessite le rôle Administrateur ici.",
		makePrivateNeedsAdmin: "Les agents ne rendent ceci privé que là où ils sont administrateurs.",
		elevationEnded: "Choisissez une fin située dans le futur.",
		oneHere: "Cet emplacement en a déjà un : modifiez-le.",
		notWorkspaceBelow: "Ceci n’est pas un espace de travail situé sous celui-ci.",
		stillMaking: "Ceci est encore en cours de configuration. Réessayez dans un instant.",
		restoreFromNearest: "Restaurez ceci depuis l’espace de travail non archivé le plus proche au-dessus.",
		mayNotMove:
			"Pour déplacer ceci, il vous faut le droit Déplacer ici et à son emplacement actuel, ainsi que le rôle Administrateur sur cet élément.",
		mayNotMoveWorkspace:
			"Pour déplacer ceci, il vous faut le droit Déplacer à son emplacement actuel et à sa destination, ainsi que le rôle Administrateur sur cet espace de travail.",
		notMovedHere: "Ce type d’espace de travail ne peut pas être placé ici.",
		moveIntoItself:
			"Un espace de travail ne peut pas être déplacé dans lui-même ni dans un espace de travail situé en dessous.",
		makeRefused: "Impossible de créer ceci : quelque chose a changé entre-temps. Réessayez.",
		keptArchived: "Ceci est archivé. Restaurez-le pour l’utiliser à nouveau.",
		fixedStays: "Ceci appartient à son espace de travail : impossible de le supprimer ou de le déplacer.",
		keptStaysPi: (file: string) =>
			`Défini dans le fichier ${file} de ce Pi. Modifiez ce fichier pour le changer ou le supprimer.`,
		keptStaysAdmin: (file: string) => `Défini par l’administrateur de cette machine dans ${file}.`,
		keptStaysOrganization: (file: string) => `Défini par votre organisation dans ${file}.`,
		staleConfig: "Son fichier de configuration a changé entre-temps : l’état le plus récent s’applique.",
		keptOtherwise: "Un autre élément a déjà cet identifiant : il n’est pas maintenu par ce fichier.",
		keptChanged: "Ceci n’est plus maintenu par ce fichier.",
		requirementLost: "Impossible de créer ceci : un élément nécessaire n’est plus disponible pour vous. Réessayez.",
		aThing: "Un élément",
		workspaces: "Espaces de travail",
		root: "Global",
		anAgent: "un agent",
		groupOutsideSubtree:
			"Ce groupe appartient à un autre espace de travail : il ne peut être utilisé que là-bas et en dessous.",
		notHere: "Ceci n’est pas ici.",
		close: "Fermer",
		policyNoMake: (by: string) =>
			by === "organization"
				? "La stratégie de votre organisation ne permet pas de créer ceci."
				: "La stratégie de l’appareil ne permet pas de créer ceci.",
		policyNotListed: (by: string) =>
			by === "organization"
				? "La stratégie de votre organisation n’autorise que ce que ses fichiers répertorient."
				: "La stratégie de l’appareil n’autorise que ce que ses fichiers répertorient.",
		policyNotAllowed: (by: string) =>
			by === "organization"
				? "Non autorisé par la stratégie de votre organisation"
				: "Non autorisé par la stratégie de l’appareil",
		policyBeingChecked: "Vérification en cours",
		policyInvalid: (by: string) =>
			by === "organization"
				? "La stratégie de votre organisation pour cet élément ne peut pas être appliquée : il n’est donc pas disponible."
				: "La stratégie de l’appareil pour cet élément ne peut pas être appliquée : il n’est donc pas disponible.",
		policyGone: "Ceci n’existe plus.",
		policyUnregistered: "Non disponible tant que son plugin n’est pas chargé.",
		policyLocked: (by: string) =>
			by === "pi"
				? "Défini dans pi.json"
				: by === "organization"
					? "Défini par la stratégie de votre organisation"
					: "Défini par la stratégie de l’appareil",
		policyUnavailable: "La stratégie n’est pas encore appliquée. Réessayez dans un instant.",
		policyNotAppliedHere: "Non appliqué ici",
		policyBeingApplied: "Application en cours",
		policyNotApplied: (by: string) =>
			by === "pi"
				? "pi.json ne peut pas être appliqué"
				: by === "organization"
					? "La stratégie de votre organisation ne peut pas être appliquée"
					: "La stratégie de l’appareil ne peut pas être appliquée",
		policyLayerUnreadable: (by: string) =>
			by === "organization"
				? "La stratégie de votre organisation ne peut pas être lue : ce qu’elle restreint n’est pas disponible."
				: "La stratégie de l’appareil ne peut pas être lue : ce qu’elle restreint n’est pas disponible.",
		policyBadMatcher: "Ce n’est pas une adresse web avec un hôte : le type n’est pas disponible.",
		policyWorkspaceKind: "Les types d’espace de travail ne peuvent pas être restreints.",
		policyNotRestrictable: "Ce type ne peut pas être restreint.",
		policyValueNotSeeded: "Les valeurs et les verrous ne concernent qu’un type dont Pi conserve un seul élément.",
		policyNoSuchField: "Ce type n’a pas de champ de ce nom.",
		policyFieldInvalid: "Valeur non valide pour ce champ.",
		policyNoLock: "Ce type accepte des valeurs, mais pas de verrou.",
		policyNotAThing: "Ce n’est pas le nom d’un élément : écrivez « <kind>:<key> » ou « <kind> ».",
		policyFieldOverridden: (by: string): string =>
			by === "admin"
				? "Défini par la stratégie de l’appareil à la place."
				: by === "organization"
					? "Défini par la stratégie de votre organisation à la place."
					: "Défini dans pi.json à la place.",
		policyPushUnanswered: "L’envoi n’a pas abouti.",
		policyPushFailed: "L’envoi a échoué. Une nouvelle tentative aura lieu.",
		policyLockWaiting: (seed: string): string => `En attente de ${seed}`,
		policyLockFieldFailed: (field: string): string => `${field} ne peut pas être appliqué`,
		policyLockNotHeld: "Le stockage ne contient pas la valeur verrouillée.",
		policyLockFailed: "Impossible de l’appliquer.",
		policyNeedsRuns: (field: string): string =>
			`Pour ce type, seule la création peut être empêchée : rien à ${field === "deny" ? "refuser" : "autoriser"}, il n’est donc pas disponible.`,
		policyKept: (by: string) =>
			by === "pi"
				? "Maintenu par pi.json."
				: by === "organization"
					? "Maintenu par la stratégie de votre organisation."
					: "Maintenu par la stratégie de l’appareil.",
		policyKeptInside: (by: string) =>
			by === "pi"
				? "Un élément qu’il contient est maintenu par pi.json : déplacez-le d’abord à l’extérieur."
				: by === "organization"
					? "Un élément qu’il contient est maintenu par la stratégie de votre organisation : déplacez-le d’abord à l’extérieur."
					: "Un élément qu’il contient est maintenu par la stratégie de l’appareil : déplacez-le d’abord à l’extérieur.",
		renameFailed: (why: string) => `Cela n’a pas fonctionné : ${why}`,
		textTooLong: "Le texte dépasserait la longueur autorisée.",
		textUnconfirmed:
			"Les modifications faites pendant une longue absence de cette page n’ont pas pu être confirmées et n’ont pas été conservées.",
		textSplitsCharacter: "Un remplacement couperait un caractère en deux.",
		textMoved: "Le texte a été réorganisé entre-temps : réessayez.",
		textAgent: "Agent",
		textNotFound: "Le texte à remplacer ne figure pas dans le texte.",
		textNotUnique: "Le texte à remplacer figure plusieurs fois dans le texte.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
