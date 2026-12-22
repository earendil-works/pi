// Spanish catalog for pi.sign-in.

import { formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/sign-in";

/** When a device link stops working: its hour and minute. */
const UNTIL: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

export const catalog = {
	namespace: "pi.sign-in",
	locale: "es",
	messages: {
		owner: "Enlace de propietario",
		invite: "Enlace de invitación",
		link: "Enlace de inicio de sesión",
		signingIn: "Iniciando sesión…",
		linkUsed: "Este enlace ya se usó o caducó. Consigue uno nuevo para iniciar sesión.",
		stillSignedIn: (name: string) => `Ya tienes la sesión iniciada como ${name}.`,
		nextTime: (address: string) =>
			`La próxima vez, abre Pi en ${address}: este navegador mantiene la sesión iniciada.`,
		continueToPi: "Ir a Pi",
		yourName: "Tu nombre",
		yourNameHint: "Las demás personas de aquí verán este nombre.",
		join: "Unirse",
		refusedInvalid:
			"Este enlace ya se usó o no es un enlace de invitación válido. Pide uno nuevo a quien te lo envió.",
		refusedExpired: "Este enlace caducó. Pide uno nuevo a quien te lo envió.",
		refusedGone: "El lugar al que lleva este enlace ya no existe.",
		refusedInviter:
			"Quien creó este enlace ya no puede invitar a personas aquí. Pide un enlace nuevo a otra persona.",
		refusedGroupGone: "El grupo al que te añade este enlace ya no existe. Pide un enlace nuevo a quien te lo envió.",
		linkFailed: "Algo salió mal. Recarga la página para volver a intentarlo.",
		ownerNotSignedOut: "Aquí no se puede cerrar la sesión de los propietarios.",
		noAccess: (owner: string) => `No tienes acceso a este Pi. Pide a ${owner} que lo comparta contigo.`,
		relayedSignInFailed: "No se pudo iniciar tu sesión en este Pi. Recarga para volver a intentarlo.",
		signInAnotherDevice: "Iniciar sesión en otro dispositivo",
		signInAnotherBrowser: "Iniciar sesión en otro navegador de este dispositivo",
		deviceLinkHint:
			"Un enlace de un solo uso inicia tu sesión en un navegador o dispositivo más. Ábrelo allí o escanea su código QR.",
		deviceLinkHere:
			"Un enlace de un solo uso inicia tu sesión en un navegador más de este dispositivo. Otros dispositivos no pueden abrirlo, porque este Pi no tiene ningún nombre de host con el que puedan conectarse.",
		newDeviceLink: "Crear un enlace nuevo",
		deviceLinkOpen: (until: number) =>
			`Abre este enlace en el otro dispositivo antes de las ${formatTime(until, UNTIL)}. Funciona una vez; un enlace nuevo lo reemplaza.`,
		deviceLinkLabel: "Enlace de inicio de sesión",
		deviceLinkQr: "El enlace de inicio de sesión como código QR",
		deviceLinkOpenHere: (until: number) =>
			`Abre este enlace en otro navegador de este dispositivo antes de las ${formatTime(until, UNTIL)}. Funciona una vez; un enlace nuevo lo reemplaza.`,
		deviceLinkExpired: "El enlace caducó. Crea uno nuevo.",
		copy: "Copiar",
		linkNoAddress:
			"Esta página llega a Pi a través de un servidor intermediario, y un enlace de inicio de sesión necesita la dirección propia de este Pi. Añade un nombre de host en Global → Dirección pública o crea el enlace en el equipo donde se ejecuta Pi.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
