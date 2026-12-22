// Spanish catalog for pi.providers.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/providers";

/** How `refreshedAt` shows the time. */
const REFRESHED: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How a lifetime shows each unit (see the providers plugin's `lifetime`). */
const HOURS: Intl.NumberFormatOptions = { style: "unit", unit: "hour", unitDisplay: "long" };
const MINUTES: Intl.NumberFormatOptions = { style: "unit", unit: "minute", unitDisplay: "long" };
const SECONDS: Intl.NumberFormatOptions = { style: "unit", unit: "second", unitDisplay: "long" };

/** `seconds` in the largest unit that divides it: "1 hora", "5 minutos", "90 segundos". */
function lifetime(seconds: number): string {
	if (seconds % 3600 === 0) return formatNumber(seconds / 3600, HOURS);
	if (seconds % 60 === 0) return formatNumber(seconds / 60, MINUTES);
	return formatNumber(seconds, SECONDS);
}

/** A list of variables, as this language joins it: one formatter, made once. */
const LIST = new Intl.ListFormat("es", { type: "conjunction" });

export const catalog = {
	namespace: "pi.providers",
	locale: "es",
	messages: {
		modelProvider: "Proveedor de modelos",
		tickRead: "Ver",
		tickUse: "Usar",
		tickManage: "Gestionar",
		tickConfigure: "Configurar",
		tickSignIn: "Iniciar sesión",
		providerText: (text: string) => text,
		provider: "Proveedor",
		status: "Estado",
		signedIn: "Sesión iniciada",
		signedInHow: (how: string) => `Sesión iniciada · ${how}`,
		methodSubscription: "suscripción",
		methodApiKey: "clave de API",
		signInAgain: "Volver a iniciar sesión",
		finishSignIn: "Termina primero de iniciar sesión.",
		models: "Modelos",
		hideModels: "Ocultar modelos",
		noModels: "No hay modelos para esta cuenta.",
		modelsUnlisted: "Ahora mismo no se pueden listar los modelos de este proveedor.",
		modelsRefreshedLabel: "Última actualización de los modelos",
		refreshedAt: (at: number) => formatTime(at, REFRESHED),
		notRefreshedYet: "Aún no",
		refreshModels: "Actualizar modelos",
		refreshFailed: "No se pudieron actualizar los modelos. Vuelve a intentarlo más tarde.",
		noCatalog: "La lista de modelos de este proveedor no se puede actualizar.",
		promptCache: "Caché de prompts",
		cacheRetention: "Retención de la caché",
		retentionShort: "Corta",
		retentionLong: "Larga",
		retentionLifetimes: (tier: string, lifetimes: string) => `${tier} (${lifetimes})`,
		lifetime: (seconds: number) => lifetime(seconds),
		keepWarm: "Mantener la caché activa",
		keepWarmHint:
			"Renueva la caché de una conversación antes de que caduque, cuando eso cueste menos que volver a escribirla.",
		model: "Modelo",
		modelSkeleton: "Nombre del modelo",
		chooseModel: "Elegir un modelo",
		noModel: "Ningún modelo elegido",
		noModelRow: "Sin modelo",
		search: "Buscar modelos",
		noneFound: "No se han encontrado modelos.",
		notAvailable: "No disponible aquí",
		noProviders: "No hay modelos disponibles. Los aporta un proveedor de modelos de este lugar o de uno superior",
		noModelsHere: "No hay modelos disponibles. Los aporta un proveedor de modelos de este lugar o de uno superior.",
		addProvider: "Añadir un proveedor de modelos",
		noModelsNotice: (noProviders: string) =>
			`${noProviders}. Hasta que se añada uno, los mensajes no reciben respuesta.`,
		modelGone: (model: string) =>
			`${model} ya no está disponible. Los mensajes no reciben respuesta hasta que elijas otro modelo.`,
		thinkingLevel: "Nivel de razonamiento",
		changeModel: "Cambiar de modelo…",
		thinkingLevelCommand: "Nivel de razonamiento…",
		modelThinkingLevel: "Cambiar el razonamiento del modelo",
		noModelChosen: "Aún no se ha elegido ningún modelo.",
		noThinkingLevels: "Este modelo no tiene niveles de razonamiento.",
		thinking: "Razonamiento",
		pickedModel: (name: string, provider: string) => `Modelo: ${name} (${provider})`,
		pickedLevel: (level: string) => `Nivel de razonamiento: ${level}`,
		modelsTitle: "Modelos",
		modelMention: "modelo",
		thinkingTitle: "Niveles de razonamiento",
		thinkingMention: "nivel de razonamiento",
		noAttempt: "Ese intento de iniciar sesión no es tuyo, ya se usó o caducó. Vuelve a iniciar sesión.",
		notInSession: "No tienes acceso a esta sesión.",
		modelsUnavailable: "No tienes acceso a estos modelos.",
		notPresent: "No estás en este espacio de trabajo.",
		notOffered: "Este modelo no se ofrece aquí.",
		signInFirst: "Vuelve a iniciar sesión en este proveedor.",
		checkName: "Usa un nombre de proveedor de 1 a 200 caracteres, sin caracteres de control.",
		checkSchema: (problem: string) => `Esta configuración de proveedor no es válida: ${problem}`,
		checkOauthIgnored: '"oauth" se ignora. Inicia sesión con OAuth en la app.',
		checkAppKeys: "Define la clave con «Iniciar sesión» y los encabezados en «Encabezados», no en la configuración.",
		checkAdminLiteral:
			'Cualquiera en este equipo puede leer este archivo. Usa "$NAME" o "!command" para la clave en su lugar.',
		checkModelTwice: (at: number) => `El modelo ${at} aparece dos veces.`,
		checkModelKey: "Define la clave en el proveedor, no en un modelo ni en una sustitución.",
		checkModelHeaders:
			"Los encabezados de un modelo solo admiten valores simples. Pon una variable o un comando en el proveedor.",
		checkRadiusRoute: "La dirección y la API de Radius vienen con su inicio de sesión y no se pueden cambiar.",
		checkEmpty: 'Debe indicar "baseUrl", "headers", "compat", "modelOverrides", "models", "apiKey" o "authHeader".',
		checkModelApi: (at: number) => `El modelo ${at} usa una API que este proveedor no admite.`,
		checkNoModels: 'Incluye al menos un modelo en "models".',
		checkCompatibleApi:
			'Define "api" en el proveedor o en cada modelo con una de estas API: openai-completions, openai-responses, anthropic-messages, google-generative-ai, mistral-conversations.',
		checkNoAddress: 'Define "baseUrl" en el proveedor o en cada modelo.',
		checkAddress: "Introduce una dirección que empiece por http:// o https://.",
		compatibleName: "Endpoint compatible",
		compatibleKey: "Clave de API",
		noModelsRefresh: "Este endpoint no tiene una lista de modelos que actualizar. Añade sus modelos en sus Ajustes.",
		composeNoApi: (model: string) => `El modelo ${model} no tiene "api". Defínela en el modelo o en el proveedor.`,
		composeNoAddress: (model: string) =>
			`El modelo ${model} no tiene "baseUrl". Defínela en el modelo o en el proveedor.`,
		keyMissing: (...names: string[]) =>
			`La clave usa ${LIST.format(names)}, que no ${names.length === 1 ? "está definida" : "están definidas"} en el shell de inicio de sesión.`,
		keyFailed: "El comando de la clave falló.",
		keyStopped: "Ahora no se pueden leer las variables del shell de inicio de sesión.",
		headerMissing: (header: string, ...names: string[]) =>
			`El encabezado ${header} usa ${LIST.format(names)}, que no ${names.length === 1 ? "está definida" : "están definidas"} en el shell de inicio de sesión.`,
		headerFailed: (header: string) => `El comando del encabezado ${header} falló.`,
		keySlow: "Obtener la clave tardó demasiado. Vuelve a intentarlo.",
		configStale: "La configuración de este modelo ha cambiado mientras tanto. Vuelve a intentarlo.",
		keySwitched: "La clave cambió mientras se hacía la solicitud. Vuelve a intentarlo.",
		addressChanged: "La dirección del proveedor cambió. Vuelve a iniciar sesión.",
		keyNotEnough: "Este proveedor necesita algo más que una clave. Inicia sesión desde la app.",
		authHeaderNoKey: "El encabezado Bearer necesita una clave.",
		ownersOnly:
			"Solo un propietario puede cambiar este proveedor, porque su clave o un encabezado usa una variable o un comando.",
		headerReference: "Solo un propietario puede usar una variable o un comando, en «Clave».",
		keyValueLiteral: 'Introduce aquí "$NAME" o "!command". Para introducir la clave en sí, usa «Iniciar sesión».',
		changedMeanwhile: "Este proveedor ha cambiado mientras tanto. Recarga y vuelve a intentarlo.",
		signInAtAddress: "Este proveedor tiene su propia dirección. Vuelve a iniciar sesión desde sus Ajustes.",
		checkModelId: (model: string) => `El ID del modelo debe ser ${model}.`,
		keptField: (file: string) => `Definido en ${file} de este Pi. Edita el archivo para cambiarlo.`,
		keyInFile: (file: string) =>
			`La clave de este proveedor está definida en ${file}, así que no puedes iniciar sesión aquí. Edita el archivo para cambiarla.`,
		keeperWaiting: "Ahora no se puede cargar este proveedor, así que no se cambió.",
		keptPending:
			"La entrada de este proveedor en models.json no está en vigor. Ejecuta `pi-roam config check` para ver por qué.",
		configNoLongerFits:
			"La configuración de este proveedor dejó de ser válida tras una actualización. Corrígela con «Editar como JSON».",
		connection: "Conexión",
		advanced: "Avanzado",
		retryRead: "Recargar los valores",
		savedReadFailed: "Guardado, pero no se pudieron cargar los valores actualizados.",
		details: "Detalles",
		copied: "Copiado",
		signInNeeded: "Hay que iniciar sesión",
		loading: "Cargando…",
		positiveInteger: "Escribe un número entero mayor que 0.",
		requiredName: "Escribe un nombre.",
		removeModelHint: (name: string) => `¿Quitar ${name} de este proveedor para todas las personas que lo usan?`,
		removeHeaderHint: (name: string) =>
			`Las solicitudes a este proveedor dejarán de incluir el encabezado ${name} configurado.`,
		address: "Dirección",
		providerDefault: "Predeterminado del proveedor",
		addressHint:
			"Las solicitudes van a esta dirección en lugar de a la del proveedor. Déjala vacía para usar la del proveedor.",
		addressHintCompatible: "La dirección del servidor y la API que usa.",
		api: "API",
		headers: "Encabezados",
		noHeaders: "No hay encabezados.",
		headerName: "Nombre",
		headerValue: "Valor",
		removeHeader: "Quitar",
		headerSet: "Definido",
		fromCommand: "De un comando",
		fromVariables: (names: readonly string[]) => `De ${LIST.format(names)}`,
		bearerHeader: "Encabezado Bearer",
		bearerHeaderHint: "Envía la clave como Authorization: Bearer.",
		editAsJson: "Editar como JSON",
		editAsJsonHint: "Configuración en JSON, sin la clave ni los encabezados",
		notJson: (problem: string) => `No es JSON: ${problem}`,
		jsonNotObject: "Introduce un objeto JSON con los campos del proveedor.",
		save: "Guardar",
		key: "Clave",
		keyStored: "Sesión iniciada",
		keyNone: "Sin definir. Inicia sesión para añadir una.",
		keyFromFile: (how: string) => `${how} (models.json)`,
		keyValue: "Valor de la clave",
		keyValueHint:
			'Introduce "$NAME" para usar una variable del shell de inicio de sesión, o "!command" para ejecutar un comando en el servidor. Ambos se leen en cada solicitud. Para introducir la clave en sí, usa «Iniciar sesión».',
		headerValues: "Valores de los encabezados",
		resetReasoning: "Restablecer el razonamiento",
		apiInherited: "La misma que el endpoint",
		fieldImages: "Admite imágenes",
		pricesHint: "Precios por millón de tokens. Deja un campo vacío si no tiene precio.",
		priceInput: "Entrada",
		priceOutput: "Salida",
		priceCacheRead: "Lecturas de caché",
		priceCacheWrite: "Escrituras en caché",
		checkNumbers:
			"Introduce números enteros mayores que 0 para la ventana de contexto y la salida máxima, y números de 0 o más para los precios.",
		anyKeyHint: "Un servidor local acepta cualquier clave.",
		addModel: "Añadir modelo",
		addedHere: "Añadido a mano, no viene del catálogo del proveedor.",
		removeModel: "Quitar modelo",
		reset: "Restablecer",
		defaultValue: (value: string) => `Predeterminado: ${value}`,
		fieldId: "ID",
		fieldName: "Nombre",
		fieldContextWindow: "Ventana de contexto",
		fieldMaxTokens: "Salida máxima",
		fieldReasoning: "Razonamiento",
		fieldInput: "Entrada",
		needsModel: "La configuración de este proveedor cambió. Vuelve a intentarlo.",
		notConfigurable: "Este proveedor de modelos no tiene configuración aquí.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
