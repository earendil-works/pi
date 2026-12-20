// Spanish catalog for pi.ssh.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/ssh";

export const catalog = {
	namespace: "pi.ssh",
	locale: "es",
	messages: {
		sshHost: "Host SSH",
		tickEdit: "Editar",
		connection: "Conexión",
		connectionAndSignIn: "Conexión e inicio de sesión",
		host: "Host",
		hostHint: "Un nombre de host o una dirección.",
		hostHintOwner: "Un nombre de host, una dirección o un alias del ~/.ssh/config de este equipo.",
		port: "Puerto",
		missingHost: "Introduce un nombre de host o una dirección.",
		invalidPort: "Introduce un puerto del 1 al 65535 o deja el campo vacío.",
		user: "Usuario",
		signIn: "Cómo inicia sesión Pi",
		signInPassword: "Contraseña",
		signInManaged: "Clave de Pi",
		signInPasted: "Pegar una clave privada",
		signInSystem: "Configuración SSH de este equipo",
		password: "Contraseña",
		passwordSaved: "Contraseña guardada.",
		passwordEntered: "Contraseña introducida: se conserva cuando guardes.",
		passwordHint: "Se guarda en el almacén de Pi; no se vuelve a mostrar.",
		replacePassword: "Reemplazar contraseña",
		publicKey: "Clave pública",
		copied: "Copiado",
		publicKeyHint: "Añádela a ~/.ssh/authorized_keys en el host, por ejemplo con este comando allí:",
		install: "Instalarla con la contraseña",
		installHint:
			"Pi inicia sesión una vez con la contraseña y añade su clave a ~/.ssh/authorized_keys. La contraseña no se guarda.",
		privateKey: "Clave privada",
		privateKeyHint: "OpenSSH o PEM. Se guarda en el almacén de Pi; no se vuelve a mostrar.",
		passphrase: "Frase de contraseña (si la clave tiene una)",
		replaceKey: "Reemplazar clave",
		keyFacts: (type: string, fingerprint: string) => `${type} · ${fingerprint}`,
		identityFile: "Archivo de identidad",
		identityFileHint:
			"Un archivo de clave privada en este equipo; vacío: los valores predeterminados de ssh, el agente y ~/.ssh/config.",
		hostKey: "Clave del host",
		noHostKeyYet: "Aún no hay ninguna clave del host de confianza: «Probar conexión» la solicita.",
		checkAgain: "Volver a comprobar",
		status: "Estado",
		ready: "Listo",
		unavailable: "No disponible",
		test: "Probar conexión",
		testing: "Probando…",
		stepReach: "Llegar al host",
		stepHostKey: "Clave del host",
		stepSignIn: "Iniciar sesión",
		stepPi: "Pi en el host",
		factAddress: "Dirección",
		factSystem: "Sistema",
		factHome: "Carpeta personal",
		factRoundTrip: "Tiempo de ida y vuelta",
		addressPort: (address: string, port: string) => `${address}, puerto ${port}`,
		milliseconds: (ms: string) => `${ms} ms`,
		trust: "Confiar en esta clave",
		trustNew: "Confiar en la nueva clave",
		keyNew: "Primer contacto. Compara esta huella digital con la del propio host antes de confiar en ella:",
		keyKnown: "Primer contacto para Pi; coincide con tu ~/.ssh/known_hosts:",
		keyTrusted: "Coincide con la clave de confianza.",
		keyChanged: (trusted: string, presented: string) =>
			`La clave del host ha cambiado: Pi confía en ${trusted} y ahora el host presenta ${presented}. Podría ser un ataque; confía en la nueva clave solo si sabes por qué ha cambiado.`,
		save: "Guardar",
		cancel: "Cancelar",
		testFirst: "Prueba primero la conexión.",
		saveAnyway: "Guardar de todos modos",
		saveAnywayHint:
			"La prueba no ha salido bien. Guarda de todos modos para añadir un host que ahora está desconectado.",
		installAtTest:
			"La clave de Pi se instala con la contraseña al probar la conexión: pruébala antes de guardar o desactiva la instalación.",
		draftUnavailable: "«Probar conexión» no está disponible para ti aquí.",
		nameFrom: (user: string, host: string) => `${user}@${host}`,
		scanAgain: "El host ha cambiado: prueba la conexión y confía en su clave antes de guardar.",
		noMake: "No puedes añadir hosts SSH aquí.",
		noEdit: "No puedes cambiar este host SSH.",
		systemOwnerOnly:
			"Solo un propietario puede usar la configuración SSH de este equipo; elige otra forma de iniciar sesión.",
		noPasswordHere:
			"Este servidor no puede iniciar sesión con contraseña (el OpenSSH de Windows no mantiene conexiones maestras).",
		notAgent: "Solo el agente de una sesión que trabaja en este equipo puede conectarse a él.",
		staleHandle: "Este secreto ya no está (se usó o esperó demasiado). Vuelve a introducirlo.",
		badKey: "No es una clave privada que Pi pueda usar, o la frase de contraseña es incorrecta.",
		noSuchHost: "Ese host no existe: comprueba el nombre de host.",
		refused:
			"El host rechazó la conexión: comprueba el puerto y que SSH (Sesión remota en un Mac) esté activado allí.",
		timedOut:
			"El host no respondió a tiempo: comprueba que esté encendido y que se pueda acceder a él desde este equipo.",
		unreachable: "No se puede acceder al host desde este equipo: comprueba la red y el nombre de host.",
		throughProxy: "Accesible a través de un proxy: se comprueba al iniciar sesión.",
		hostKeyUnknown: "La clave del host aún no es de confianza: prueba la conexión y confía en ella.",
		hostKeyChanged:
			"La clave del host ha cambiado desde que se confió en ella: prueba la conexión y confía en la nueva clave solo si sabes por qué ha cambiado.",
		signInRefused: (methods: string) =>
			`No se pudo iniciar sesión en el host: comprueba el usuario y la contraseña o la clave. El host ofrece: ${methods}.`,
		noDaemon: (system: string) =>
			`Pi no puede ejecutarse en el sistema de este host (${system}): este Pi no tiene un daemon pi-env para él.`,
		noAgent:
			"ssh-agent no está disponible en este equipo y una clave lo necesita: instala el ssh-agent de OpenSSH o inicia sesión con una contraseña.",
		connectFailed: "No se pudo conectar con el host: en los detalles está lo que informó ssh.",
		backgrounded: "ssh pasó a segundo plano en lugar de mantener la conexión: vuelve a probar.",
		needsJump:
			"La configuración SSH de este equipo llega al host a través de un host de salto o un proxy: solo un propietario puede usarlo, iniciando sesión con la configuración SSH de este equipo.",
		credentialsAgain:
			"Un nuevo host, puerto o clave del host requiere de nuevo la contraseña o la clave: introdúcela junto con el cambio.",
		savedElsewhere:
			"La contraseña o la clave guardada solo se prueba en el host y el puerto guardados: guarda la nueva dirección con una nueva contraseña o clave, o introduce una para probar.",
		tooManyStaged: "Hay demasiados secretos en espera: crea o guarda primero, o espera unos minutos.",
		refusedBefore:
			"Iniciar sesión en el host de esta forma ya falló antes: Pi no lo volverá a intentar hasta que cambien la contraseña, la clave o la dirección.",
		details: "Detalles",
		duplicateKeyType: "Dos claves de confianza del mismo tipo: confía en las claves que presenta ahora el host.",
		testTimedOut: "La prueba tardó demasiado y se detuvo: vuelve a probar.",
		notOnWindows:
			"Los hosts SSH aún no están disponibles en Windows: Pi Roam para Windows está en desarrollo (ERNDL-1059).",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
