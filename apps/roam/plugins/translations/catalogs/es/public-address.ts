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
		help: "Los nombres de host en los que responde este Pi además de localhost, como el que le reenvía un proxy inverso o un túnel.",
		hosts: "Nombres de host",
		none: "Aún ninguno.",
		add: "Añadir",
		current: "Esta página",
		change: (host: string) => `Cambiar ${host}`,
		remove: (host: string) => `Quitar ${host}`,
		removeTitle: (host: string) => `¿Quitar ${host}?`,
		removeText: "A partir de entonces, este Pi rechaza las solicitudes dirigidas a este nombre de host.",
		removeHere:
			"Esta página usa este nombre de host, así que dejará de funcionar en cuanto se quite. Para seguir trabajando, abre este Pi en localhost o en otro nombre de host.",
		removeAct: "Quitar",
		editTitle: "Cambiar nombre de host",
		editText: "A partir de entonces, este Pi rechaza las solicitudes dirigidas al nombre antiguo.",
		editHere:
			"Esta página usa este nombre de host, así que dejará de funcionar en cuanto cambie. Para seguir trabajando, abre este Pi en el nombre nuevo.",
		hostName: "Nombre de host",
		save: "Guardar",
		cancel: "Cancelar",
		others: (hosts: string) => `Otros complementos permiten: ${hosts}.`,
		onlyLocal: "Se rechazan las solicitudes para otros nombres de host; localhost siempre funciona.",
		notHost:
			"Introduce un nombre de host con letras, dígitos, puntos y guiones y, si quieres, un puerto tras dos puntos (example.com:8443).",
		already: "Este nombre de host ya está en la lista.",
		tooMany: "Puedes añadir como máximo 32 nombres de host. Quita uno primero.",
		signInElsewhere: "Otros dispositivos",
		offerHost:
			"Para acceder a este Pi desde otros dispositivos, añade el nombre de host que le reenvía un proxy inverso o un túnel.",
		offerOpen: "Añadir un nombre de host",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
