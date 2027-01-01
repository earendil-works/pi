// French catalog for pi.layout.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/web/layout";

export const catalog = {
	namespace: "pi.layout",
	locale: "fr",
	messages: {
		resize: "Redimensionner",
		close: (pane: string) => `Fermer ${pane}`,
		closeTab: "Fermer",
		closeOthers: "Fermer les autres",
		closeRight: "Fermer les onglets à droite",
		closeAll: "Tout fermer",
		openTabs: (count: number) => `Onglets · ${formatNumber(count)}`,
		unseen: "Nouveau",
		tabs: "Onglets",
		groupMenu: "Actions des onglets",
		tabMenu: (tab: string) => `Actions pour ${tab}`,
		backToTabs: "Retour aux onglets",
		focusLeft: "Aller au panneau de gauche",
		focusRight: "Aller au panneau de droite",
		focusUp: "Aller au panneau supérieur",
		focusDown: "Aller au panneau inférieur",
		moveLeft: "Déplacer le panneau vers la gauche",
		moveRight: "Déplacer le panneau vers la droite",
		moveUp: "Déplacer le panneau vers le haut",
		moveDown: "Déplacer le panneau vers le bas",
		splitRight: "Diviser le panneau vers la droite",
		splitDown: "Diviser le panneau vers le bas",
		closePane: "Fermer le panneau",
		zoomPane: "Agrandir le panneau",
		previousTab: "Onglet précédent",
		nextTab: "Onglet suivant",
		goToTab: "Aller à l’onglet…",
		selectAll: "Tout sélectionner",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
