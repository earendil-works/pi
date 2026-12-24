// Spanish catalog for pi.auth.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/auth";

export const catalog = {
	namespace: "pi.auth",
	locale: "es",
	messages: {
		method: "Cómo iniciar sesión",
		openProvider: (provider: string) => `Abrir ${provider} para iniciar sesión`,
		copy: "Copiar",
		copied: "Copiado",
		scanOther: "O escanéalo con tu teléfono para iniciar sesión allí",
		scanLabel: (provider: string) => `Código QR para iniciar sesión en ${provider}`,
		submit: "Continuar",
		show: "Mostrar",
		hide: "Ocultar",
		working: "Iniciando sesión…",
		done: "Sesión iniciada",
		tryAgain: "Volver a intentarlo",
		otherWay: "Iniciar sesión de otra forma",
		cancel: "Cancelar",
		noSignIn: "Aquí no puedes iniciar sesión en este proveedor.",
		signIn: "Iniciar sesión",
		doesntWork: "¿No funciona?",
		pasteEndedOn: "Pega la dirección en la que terminaste",
		pasteReturn: (address: string) =>
			`Después de iniciar sesión, tu navegador muestra una página que no carga (${address}). Copia la dirección de esa página y pégala aquí.`,
		chooseMethod: "¿Cómo quieres iniciar sesión?",
		withBrowser: "Iniciar sesión con tu navegador",
		pasteCode: "Pegar un código",
		codeElsewhere: "Usar un código en otro dispositivo",
		enterpriseAddress: "La dirección de tu GitHub Enterprise. Déjala vacía para github.com.",
		pasteProviderCode: (provider: string) => `Inicia sesión allí y después pega el código que muestra ${provider}.`,
		pasteAddress: "Si tu navegador termina en una página que no se abre, copia su dirección y pégala aquí.",
		finishing: "Terminando de iniciar sesión…",
		waitingForYou: "Esperando a que inicies sesión…",
		enablingModels: "Activando tus modelos…",
		enablingAccess: (provider: string) => `Activando el acceso a la API en ${provider}…`,
		failed: "No se pudo iniciar sesión.",
		failedTo: (provider: string) => `No se pudo iniciar sesión en ${provider}.`,
		olderCode: "Ese código es de un intento anterior de iniciar sesión. Vuelve a intentarlo y pega el código nuevo.",
		olderAddress:
			"Esa dirección es de un intento anterior de iniciar sesión. Vuelve a intentarlo y pega la dirección en la que termina tu navegador.",
		noCode: (provider: string) => `Lo que pegaste no contenía ningún código. Pega el código que muestra ${provider}.`,
		noCodeInAddress: (provider: string) =>
			`Esa dirección no contiene ningún código de ${provider}. Pega la dirección completa en la que terminó tu navegador después de iniciar sesión.`,
		wholeAddress: "Pega la dirección completa en la que terminó tu navegador.",
		otherAddress:
			"Esa dirección es de otra página. Pega la dirección en la que terminó tu navegador después de iniciar sesión.",
		portTaken: (provider: string) =>
			`Otro intento de iniciar sesión en ${provider} sigue esperando en este Pi. Termínalo o cancélalo y vuelve a intentarlo.`,
		notEnterprise:
			"Esa no es una dirección de GitHub Enterprise. Vuelve a intentarlo con una dirección como empresa.ghe.com o déjala vacía.",
		codeRanOut: "El código caducó antes de que iniciaras sesión. Vuelve a intentarlo para obtener un código nuevo.",
		clockDrift: (provider: string) =>
			`El código caducó antes de que ${provider} confirmara tu inicio de sesión. Comprueba el reloj de este Pi y vuelve a iniciar sesión.`,
		declined: (provider: string) => `Se rechazó el inicio de sesión en ${provider}. Vuelve a iniciar sesión.`,
		cancelled: "Se canceló el inicio de sesión.",
		slowAnswer: (provider: string) => `${provider} tardó demasiado en responder. Vuelve a iniciar sesión.`,
		noCodeSignIn: (provider: string) =>
			`${provider} no permite iniciar sesión con un código aquí. Inicia sesión con tu navegador.`,
		noApiKey: (provider: string) =>
			`${provider} no le dio a Pi ninguna clave de API. Termina de configurar tu cuenta allí y vuelve a intentarlo.`,
		notAccepted: (provider: string) => `${provider} no te dejó iniciar sesión. Vuelve a iniciar sesión.`,
		notCompleted: (provider: string) => `El inicio de sesión en ${provider} no terminó. Vuelve a iniciar sesión.`,
		refused: (provider: string) => `${provider} se negó a iniciar tu sesión.`,
		notUnderstood: (provider: string) =>
			`${provider} respondió de una forma que Pi no entiende. Vuelve a intentarlo más tarde.`,
		unreachable: (provider: string) =>
			`Pi no pudo conectar con ${provider}. Comprueba la conexión de este Pi y vuelve a intentarlo.`,
		expired: "El inicio de sesión tardó demasiado.",
		stopped: "Se interrumpió el inicio de sesión. Vuelve a iniciar sesión.",
		noAttempt: "Ese intento de iniciar sesión no es tuyo, ya se usó o caducó. Vuelve a iniciar sesión.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
