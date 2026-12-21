// Spanish catalog for pi.public-address.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/public-address";

export const catalog = {
	namespace: "pi.public-address",
	locale: "es",
	messages: {
		kindTitle: "Dirección pública",
		tickRead: "Leer",
		tickEdit: "Editar",
		help: "Los nombres de host en los que responde este Pi además de localhost: el que le reenvía un proxy inverso o un túnel.",
		hosts: "Nombres de host",
		none: "Aún ninguno.",
		add: "Añadir",
		current: "Esta página",
		change: (host: string) => `Cambiar ${host}`,
		remove: (host: string) => `Quitar ${host}`,
		removeTitle: (host: string) => `¿Quitar ${host}?`,
		removeText: "A partir de ese momento se rechazan las solicitudes dirigidas a él.",
		removeHere:
			"Esta página lo usa: dejará de funcionar en cuanto se quite. Abre el Pi en localhost o en otro nombre de host para continuar.",
		removeAct: "Quitar",
		editTitle: "Cambiar nombre de host",
		editText: "A partir de ese momento se rechazan las solicitudes dirigidas al nombre antiguo.",
		editHere:
			"Esta página lo usa: dejará de funcionar en cuanto cambie. Abre el Pi en el nombre nuevo para continuar.",
		hostName: "Nombre de host",
		save: "Guardar",
		cancel: "Cancelar",
		others: (hosts: string) => `Otros complementos permiten: ${hosts}.`,
		onlyLocal: "Se rechazan las solicitudes para otros nombres de host; localhost siempre funciona.",
		notHost:
			"No es un nombre de host: letras, dígitos, puntos y guiones, y un puerto tras dos puntos (example.com:8443).",
		already: "Ya está en la lista.",
		tooMany: "Como máximo 32 nombres de host.",
		signInElsewhere: "Iniciar sesión desde otro dispositivo",
		offerHost:
			"Otros dispositivos acceden a este Pi a través de un nombre de host que le reenvía un proxy inverso o un túnel, una vez que lo añadas aquí.",
		offerOpen: "Añadir un nombre de host",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
