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
		linkUsed: "Ce lien a déjà été utilisé ou a expiré. Obtenez-en un nouveau pour vous connecter.",
		stillSignedIn: (name: string) => `Ce navigateur est déjà connecté en tant que ${name}.`,
		nextTime: (address: string) =>
			`La prochaine fois, ouvrez Pi à l’adresse ${address} : ce navigateur reste connecté.`,
		continueToPi: "Continuer vers Pi",
		yourName: "Votre nom",
		yourNameHint: "Les autres personnes ici verront ce nom.",
		join: "Rejoindre",
		refusedInvalid:
			"Ce lien a déjà été utilisé ou n’est pas un lien d’invitation valide. Demandez-en un nouveau à la personne qui vous l’a envoyé.",
		refusedExpired: "Ce lien a expiré. Demandez-en un nouveau à la personne qui vous l’a envoyé.",
		refusedGone: "L’emplacement auquel mène ce lien n’existe plus.",
		refusedInviter:
			"La personne qui a créé ce lien ne peut plus inviter personne ici. Demandez un nouveau lien à quelqu’un d’autre.",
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
			"Un lien à usage unique connecte un autre navigateur de cet appareil à votre nom. Les autres appareils ne peuvent pas l’ouvrir, car ce Pi n’a aucun nom d’hôte qu’ils puissent joindre.",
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
			"Cette page joint Pi par un relais, et un lien de connexion nécessite l’adresse propre de ce Pi. Ajoutez un nom d’hôte dans Global → Adresse publique, ou créez le lien sur l’ordinateur où Pi s’exécute.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
