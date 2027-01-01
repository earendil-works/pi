// French catalog for pi.sign-in.

import { formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/sign-in";

/** When a device link stops working: its hour and minute. */
const UNTIL: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

export const catalog = {
	namespace: "pi.sign-in",
	locale: "fr",
	messages: {
		owner: "Lien du propriétaire",
		invite: "Lien d’invitation",
		link: "Lien de connexion",
		signingIn: "Connexion…",
		linkUsed: "Ce lien a déjà été utilisé ou a expiré.",
		stillSignedIn: (name: string) => `Ce navigateur est déjà connecté en tant que ${name}.`,
		nextTime: (address: string) =>
			`La prochaine fois, ouvrez Pi à l’adresse ${address} : ce navigateur reste connecté.`,
		continueToPi: "Continuer vers Pi",
		yourName: "Votre nom",
		yourNameHint: "Le nom que les autres personnes voient ici.",
		join: "Rejoindre",
		refusedInvalid: "Ce lien a déjà été utilisé ou n’est pas un lien d’invitation valide.",
		refusedExpired: "Ce lien a expiré. Demandez-en un nouveau à la personne qui vous l’a envoyé.",
		refusedGone: "L’emplacement auquel mène ce lien n’existe plus.",
		refusedInviter:
			"La personne qui a créé ce lien ne peut plus inviter personne ici. Demandez un nouveau lien à une personne de cet emplacement.",
		refusedGroupGone:
			"Le groupe auquel ce lien vous ajoute n’existe plus. Demandez un nouveau lien à la personne qui vous l’a envoyé.",
		linkFailed: "Une erreur s’est produite. Rechargez la page pour réessayer.",
		ownerNotSignedOut: "Les propriétaires ne peuvent pas être déconnectés ici.",
		noAccess: (owner: string) => `Vous n’avez pas accès à ce Pi. Demandez à ${owner} de le partager avec vous.`,
		relayedSignInFailed: "Impossible de vous connecter à ce Pi. Rechargez la page pour réessayer.",
		signInAnotherDevice: "Connecter un autre appareil",
		signInAnotherBrowser: "Connecter un autre navigateur sur cet appareil",
		deviceLinkHint:
			"Un lien à usage unique connecte un autre navigateur ou appareil à votre nom. Ouvrez-le là-bas, ou scannez son code QR.",
		deviceLinkHere:
			"Un lien à usage unique connecte un autre navigateur à votre nom, sur cet appareil uniquement : ce Pi n’a aucun nom d’hôte que les autres appareils puissent joindre.",
		newDeviceLink: "Créer un nouveau lien",
		deviceLinkOpen: (until: number) =>
			`Ouvrez ce lien sur l’autre appareil avant ${formatTime(until, UNTIL)}. Il ne fonctionne qu’une fois ; un nouveau lien le remplace.`,
		deviceLinkLabel: "Lien de connexion",
		deviceLinkQr: "Le lien de connexion sous forme de code QR",
		deviceLinkOpenHere: (until: number) =>
			`Ouvrez ce lien dans un autre navigateur de cet appareil avant ${formatTime(until, UNTIL)}. Il ne fonctionne qu’une fois ; un nouveau lien le remplace.`,
		deviceLinkExpired: "Le lien a expiré. Créez-en un nouveau.",
		copy: "Copier",
		linkNoAddress:
			"Un lien de connexion nécessite l’adresse propre de ce Pi, et cette page passe par un relais. Donnez une adresse publique au Pi, ou créez le lien là où Pi s’exécute.",
		linkNotHere: "Vous ne pouvez pas créer de lien de connexion ici. Ouvrez Pi dans un navigateur et créez-le là.",
		homeScreen: "Écran d’accueil",
		homeTitle: "Ajoutez Pi à votre écran d’accueil",
		homeText:
			"Pi a sa propre icône et s’ouvre sans le navigateur autour. À la première ouverture, il se connecte tout seul à votre nom.",
		homeShow: "Montrez-moi comment",
		homeShare:
			"Touchez Partager (derrière •••, sur iOS 27 derrière ≡ dans la barre d’adresse), puis En voir plus, s’il est là.",
		homeAdd: "Touchez Sur l’écran d’accueil. Il faut peut-être faire défiler vers le bas.",
		homeConfirm: "Laissez Ouvrir comme app web activé et touchez Ajouter.",
		homeOpenSoon:
			"Ouvrez ensuite Pi depuis sa nouvelle icône dans la journée, pour qu’il puisse se connecter tout seul.",
		homeOpenOnceMore:
			"Ouvrez ensuite Pi depuis sa nouvelle icône. Il vous demande de vous connecter une dernière fois.",
		homeOldIcon: "Si une ancienne icône de Pi vous demande de vous connecter, vous pouvez la supprimer.",
		homeSignInFirst: "Connectez-vous d’abord à Pi dans ce navigateur",
		homeSignInFirstText:
			"Là où vous êtes connecté à Pi, ouvrez Vos paramètres, Connecter un autre appareil, et ouvrez ce lien ici. Ajoutez ensuite Pi à votre écran d’accueil.",
		homeSignInFirstOwner: "Sur l’ordinateur où Pi s’exécute, la commande pi-roam login crée aussi un tel lien.",
		homeElsewhere: "Ouvrez cette page sur un iPhone ou un iPad",
		homeElsewhereText: "Elle y ajoute Pi à l’écran d’accueil.",
		homeFailed: "Pi n’a pas répondu",
		tryAgain: "Réessayer",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
