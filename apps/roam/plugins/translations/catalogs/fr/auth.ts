// French catalog for pi.auth.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/auth";

export const catalog = {
	namespace: "pi.auth",
	locale: "fr",
	messages: {
		method: "Méthode de connexion",
		openProvider: (provider: string) => `Ouvrir ${provider} pour se connecter`,
		copy: "Copier",
		copied: "Copié",
		scanOther: "Ou scannez ce code avec votre téléphone pour vous y connecter",
		scanLabel: (provider: string) => `Code QR pour se connecter à ${provider}`,
		submit: "Continuer",
		show: "Afficher",
		hide: "Masquer",
		working: "Connexion…",
		done: "Connecté",
		tryAgain: "Réessayer",
		otherWay: "Se connecter autrement",
		cancel: "Annuler",
		noSignIn: "Vous ne pouvez pas vous connecter à ce fournisseur ici.",
		signIn: "Se connecter",
		doesntWork: "Cela ne fonctionne pas ?",
		pasteEndedOn: "Collez l’adresse de la page d’arrivée",
		pasteReturn: (address: string) =>
			`Après la connexion, votre navigateur affiche une page qui ne se charge pas (${address}). Copiez l’adresse de cette page et collez-la ici.`,
		chooseMethod: "Comment voulez-vous vous connecter ?",
		withBrowser: "Se connecter avec votre navigateur",
		pasteCode: "Coller plutôt un code",
		codeElsewhere: "Utiliser un code sur un autre appareil",
		enterpriseAddress: "Votre adresse GitHub Enterprise. Laissez ce champ vide pour github.com.",
		pasteProviderCode: (provider: string) => `Connectez-vous là-bas, puis collez le code qu’affiche ${provider}.`,
		pasteAddress: "Si votre navigateur arrive sur une page qui ne s’ouvre pas, copiez son adresse et collez-la ici.",
		finishing: "Finalisation de la connexion…",
		waitingForYou: "En attente de votre connexion…",
		enablingModels: "Activation de vos modèles…",
		enablingAccess: (provider: string) => `Activation de l’accès à l’API chez ${provider}…`,
		failed: "La connexion a échoué.",
		failedTo: (provider: string) => `La connexion à ${provider} a échoué.`,
		olderCode: "Ce code provient d’une tentative de connexion précédente. Réessayez, puis collez le nouveau code.",
		olderAddress:
			"Cette adresse provient d’une tentative de connexion précédente. Réessayez, puis collez l’adresse de la page où arrive votre navigateur.",
		noCode: (provider: string) =>
			`Ce que vous avez collé ne contient aucun code. Collez le code qu’affiche ${provider}.`,
		noCodeInAddress: (provider: string) =>
			`Cette adresse ne contient aucun code de ${provider}. Collez l’adresse complète de la page où votre navigateur est arrivé après la connexion.`,
		wholeAddress: "Collez l’adresse complète de la page où votre navigateur est arrivé.",
		otherAddress:
			"Cette adresse est celle d’une autre page. Collez l’adresse de la page où votre navigateur est arrivé après la connexion.",
		portTaken: (provider: string) =>
			`Une autre tentative de connexion à ${provider} est toujours en attente sur ce Pi. Terminez-la ou annulez-la, puis réessayez.`,
		notEnterprise:
			"Ce n’est pas une adresse GitHub Enterprise. Réessayez avec une adresse comme company.ghe.com, ou laissez le champ vide.",
		codeRanOut: "Le code a expiré avant votre connexion. Réessayez pour obtenir un nouveau code.",
		clockDrift: (provider: string) =>
			`Le code a expiré avant que ${provider} ne confirme votre connexion. Vérifiez l’horloge de ce Pi, puis réessayez de vous connecter.`,
		declined: (provider: string) => `La connexion à ${provider} a été refusée. Réessayez de vous connecter.`,
		cancelled: "La connexion a été annulée.",
		slowAnswer: (provider: string) => `${provider} a mis trop de temps à répondre. Réessayez de vous connecter.`,
		noCodeSignIn: (provider: string) =>
			`${provider} ne permet pas de se connecter avec un code ici. Connectez-vous plutôt avec votre navigateur.`,
		noApiKey: (provider: string) =>
			`${provider} n’a fourni aucune clé d’API à Pi. Terminez la configuration de votre compte là-bas, puis réessayez.`,
		notAccepted: (provider: string) => `${provider} n’a pas accepté votre connexion. Réessayez de vous connecter.`,
		notCompleted: (provider: string) => `La connexion à ${provider} n’a pas abouti. Réessayez de vous connecter.`,
		refused: (provider: string) => `${provider} a refusé votre connexion.`,
		notUnderstood: (provider: string) =>
			`${provider} a répondu d’une manière que Pi ne comprend pas. Réessayez plus tard.`,
		unreachable: (provider: string) =>
			`Pi n’a pas pu joindre ${provider}. Vérifiez la connexion réseau de ce Pi, puis réessayez.`,
		expired: "La connexion a pris trop de temps.",
		stopped: "La connexion a été interrompue. Réessayez de vous connecter.",
		noAttempt:
			"Cette tentative de connexion ne vous appartient pas, a déjà été utilisée ou a expiré. Réessayez de vous connecter.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
