// The built-in plugins' titles and descriptions in Spanish, by plugin name (their `plugin.json`s' English otherwise).

import type { PluginTextsEntry } from "@earendil-works/pi-roam/v1/web";

/** Every built-in plugin's Spanish title and description. */
export const pluginTexts: PluginTextsEntry = {
	locale: "es",
	plugins: {
		"pi.agent-to-agent": {
			title: "De agente a agente",
			description:
				"El agente principal de una sesión envía mensajes y preguntas a los agentes de otras sesiones de su red, los detiene y responde a quienes le escribieron.",
		},
		"pi.auth": {
			title: "Métodos de inicio de sesión",
			description:
				"Flujos de inicio de sesión con servicios externos: los intentos y sus formularios, y los regresos del navegador recibidos en la dirección de retorno propia de Pi.",
		},
		"pi.backup": {
			title: "Copia de seguridad",
			description:
				"Destinos de copia de seguridad, subidas y restauración, y lo que una restauración conserva sobre el Pi restaurado.",
		},
		"pi.canvas": {
			title: "Lienzo",
			description:
				"Tableros compartidos en los que personas y agentes dibujan juntos, en directo, con los cursores de todos.",
		},
		"pi.chrome": {
			title: "Marco de la página",
			description:
				"El marco de la página: el selector y los mosaicos de apps, la página Complementos, los ajustes de cada persona, la apariencia y el idioma.",
		},
		"pi.coding": {
			title: "Programación",
			description: "La app de programación y sus tipos de espacio de trabajo: proyectos y sus sesiones.",
		},
		"pi.commands": {
			title: "Comandos y teclas",
			description:
				"Comandos, la paleta de comandos y los atajos de teclado, con un editor para las teclas de cada persona.",
		},
		"pi.context": {
			title: "Herramientas de contexto",
			description:
				"Las herramientas de los agentes sobre su propio contexto: buscar y leer los mensajes anteriores de su conversación y traspasar a un contexto nuevo.",
		},
		"pi.control": {
			title: "Complementos",
			description:
				"La vista de complementos del propietario: su estado, Aplicar y reiniciar, para personas y agentes.",
		},
		"pi.debug": {
			title: "Información de la sesión",
			description:
				"Información de la sesión: una vista de depuración de una sesión, sus conversaciones, el prompt y las herramientas resueltos, un registro de cada ejecución, sus tareas y documentos de Durable, y dónde se guarda.",
		},
		"pi.docs": {
			title: "Documentación",
			description:
				"Explica a cada agente qué son Pi y Pi Roam, y le permite leer la documentación de Pi Roam y la de cada complemento.",
		},
		"pi.environments": {
			title: "Equipos",
			description:
				"La interfaz de equipos, Este dispositivo y la regla de equipos, las conexiones a equipos y las solicitudes HTTP enviadas desde un equipo.",
		},
		"pi.files": {
			title: "Archivos",
			description:
				"Los archivos de un equipo desde una sesión: navegación, vistas previas, descargas y subidas, y los archivos adjuntos del cuadro de mensaje.",
		},
		"pi.git": {
			title: "Git",
			description:
				"Repositorios Git para revisiones de control de versiones: los commits de una rama desde que se separó de la rama predeterminada, los cambios sin confirmar y sus diferencias.",
		},
		"pi.harness": {
			title: "Entorno del agente",
			description:
				"El entorno de ejecución del agente en el worker de una sesión: las herramientas y partes de los tipos, y las herramientas de elementos de los agentes.",
		},
		"pi.home": {
			title: "Inicio",
			description:
				"La app de inicio: la introducción a Pi Roam, el primer arranque de un Pi nuevo (un proveedor de modelos elegido junto a los elementos de Global) y el Inicio habitual (apps, elementos de Global, modelos).",
		},
		"pi.host-bridge": {
			title: "Puente con la app de escritorio",
			description: "El lado de la página del canal con las apps de escritorio y el shell de Radius.",
		},
		"pi.html-widgets": {
			title: "Widgets HTML",
			description:
				"Widgets HTML que escriben los agentes, con todas sus versiones guardadas, cada uno mostrado en su propio marco aislado.",
		},
		"pi.layout": {
			title: "Disposición de paneles",
			description: "La cuadrícula de paneles de una página: divisiones, chips y paneles que se mueven.",
		},
		"pi.markdown-documents": {
			title: "Documentos Markdown",
			description:
				"Documentos Markdown que escriben agentes y personas, con todas sus versiones guardadas y comentarios enviados al agente de la sesión.",
		},
		"pi.mcp": {
			title: "Servidores MCP",
			description:
				"Servidores de Model Context Protocol a los que se conecta Pi, sus inicios de sesión y herramientas, y los servidores de los archivos mcp.json.",
		},
		"pi.mentions": {
			title: "Menciones",
			description:
				"Menciones en el cuadro de mensaje: @ personas, agentes y otros tipos de mención, expandidas para el agente al enviarse.",
		},
		"pi.model-tools": {
			title: "Herramientas de modelos",
			description:
				"Las herramientas de generación de imágenes y de clasificación de los agentes, sobre los modelos que ofrecen sus proveedores de modelos.",
		},
		"pi.onboarding": {
			title: "Construye tu Pi",
			description:
				"Un recorrido por tu Pi real para sus propietarios: los elementos de Global, una sesión y su agente, lo que crea y tu Pi en tu teléfono. «Hacer un recorrido» lo abre desde Inicio o desde una sesión nueva en Programación.",
		},
		"pi.ports": {
			title: "Reenvíos de puerto",
			description:
				"Reenvíos de puerto: un programa en un puerto de un equipo accesible en una dirección propia, privada o pública.",
		},
		"pi.preferences": {
			title: "Preferencias",
			description:
				"Valores personales con versiones, sus controles y las secciones que los complementos añaden a los ajustes de cada persona.",
		},
		"pi.prompt": {
			title: "Prompt",
			description:
				"Lo que llega al prompt de los agentes: instrucciones, archivos AGENTS.md, habilidades y plantillas de prompt.",
		},
		"pi.providers": {
			title: "Proveedores de modelos",
			description: "La interfaz de proveedores de modelos y sus tipos, y de dónde vienen las credenciales.",
		},
		"pi.public-address": {
			title: "Dirección pública",
			description:
				"Los nombres de host en los que responde este Pi además de localhost, como el que le reenvía un proxy inverso o un túnel.",
		},
		"pi.radius": {
			title: "Radius",
			description:
				"El inicio de sesión del Pi en Radius: sus modelos, su servidor MCP, sus equipos y el acceso remoto a través de Radius.",
		},
		"pi.roam-mcp": {
			title: "Roam MCP",
			description:
				"Permite conectar clientes MCP a espacios de trabajo seleccionados con acceso limitado y revocable.",
		},
		"pi.runner": {
			title: "Ejecutor de sesiones",
			description: "Ejecuta el worker de cada sesión como un proceso propio.",
		},
		"pi.search": {
			title: "Búsqueda de sesiones",
			description:
				"Búsqueda en las transcripciones de las sesiones, a partir de un índice guardado junto a los datos del Pi.",
		},
		"pi.secrets": {
			title: "Secretos",
			description:
				"Valores cifrados, claves de recuperación y migración entre almacenes en archivo, en el Llavero de macOS y de complementos.",
		},
		"pi.sessions": {
			title: "Sesiones",
			description: "El tipo de espacio de trabajo de sesión y su agente.",
		},
		"pi.shell-env": {
			title: "Entorno del shell",
			description:
				"El entorno del shell de inicio de sesión en el equipo del servidor, actualizado cuando cambian sus archivos de inicio.",
		},
		"pi.sign-in": {
			title: "Inicio de sesión",
			description: "Inicios de sesión por token, el enlace del propietario y la página de invitación.",
		},
		"pi.ssh": {
			title: "Hosts SSH",
			description: "Hosts SSH como equipos: sus conexiones, claves y los alias ssh de los propietarios.",
		},
		"pi.subagents": {
			title: "Subagentes",
			description:
				"Subagentes que inicia el agente de una sesión, sus tarjetas en la transcripción y el cambio a uno de ellos.",
		},
		"pi.terminals": {
			title: "Terminales",
			description:
				"Los terminales de una sesión, que el daemon del equipo mantiene en ejecución, con las herramientas de terminal de los agentes.",
		},
		"pi.things": {
			title: "Espacios de trabajo",
			description:
				"Las páginas de la capa de elementos: Ajustes, Compartir, los diálogos de añadir, invitar, gestionar y mover, personas y grupos.",
		},
		"pi.tools": {
			title: "Herramientas de programación",
			description: "Las herramientas de programación read, write, edit y bash, y sus tarjetas en la transcripción.",
		},
		"pi.transcript": {
			title: "Transcripción",
			description:
				"La transcripción de una conversación y el cuadro de mensaje, con sus botones, autocompletados y archivos adjuntos.",
		},
		"pi.vcs": {
			title: "Control de versiones",
			description:
				"Los cambios de una sesión como revisión: la pila desde la rama base hasta la copia de trabajo, las diferencias y los comentarios entre personas y el agente. Los backends (Git) vienen de otros complementos.",
		},
		"pi.translations": {
			title: "Traducciones",
			description: "Los textos de los complementos integrados en otros idiomas además del inglés.",
		},
	},
};
