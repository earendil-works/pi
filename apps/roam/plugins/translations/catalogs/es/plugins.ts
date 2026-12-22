// The built-in plugins' titles and descriptions in Spanish, by plugin name (their `plugin.json`s' English otherwise).

import type { PluginTextsEntry } from "@earendil-works/pi-roam/v1/web";

/** Every built-in plugin's Spanish title and description. */
export const pluginTexts: PluginTextsEntry = {
	locale: "es",
	plugins: {
		"pi.agent-to-agent": {
			title: "De agente a agente",
			description:
				"Permite al agente principal de una sesión enviar mensajes a los agentes de otras sesiones de su red de agentes, hacerles preguntas y detenerlos, y responder a quienes le escribieron.",
		},
		"pi.auth": {
			title: "Métodos de inicio de sesión",
			description:
				"El inicio de sesión en servicios externos, como proveedores de modelos, servidores MCP y Radius: el formulario de inicio de sesión y la vuelta del navegador a Pi.",
		},
		"pi.backup": {
			title: "Copia de seguridad",
			description:
				"Hace copias de seguridad de las sesiones y los datos de este Pi en una carpeta de uno de sus equipos o en Radius, y restaura un Pi nuevo a partir de una copia de seguridad.",
		},
		"pi.canvas": {
			title: "Lienzo",
			description:
				"Tableros compartidos en los que personas y agentes dibujan juntos, en directo, con los cursores de todos.",
		},
		"pi.chrome": {
			title: "Marco de la página",
			description:
				"El selector y los mosaicos de apps, la página Complementos y los ajustes propios de cada persona, como la apariencia y el idioma.",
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
				"Las herramientas de los agentes para su propio contexto: buscar y leer los mensajes anteriores de su conversación y traspasar a un contexto nuevo.",
		},
		"pi.control": {
			title: "Complementos",
			description:
				"Permite a los propietarios y a los agentes ver el estado de cada complemento, añadir complementos desde npm, Git o una carpeta, aplicar los cambios y reiniciar Pi.",
		},
		"pi.debug": {
			title: "Información de la sesión",
			description:
				"Una vista de depuración de una sesión: sus conversaciones, el prompt y las herramientas resueltos, un registro de cada ejecución, sus tareas y documentos de Durable, y dónde se guarda.",
		},
		"pi.docs": {
			title: "Documentación",
			description:
				"Explica a cada agente qué son Pi y Pi Roam, y le permite leer la documentación de Pi Roam y la de cada complemento.",
		},
		"pi.environments": {
			title: "Equipos",
			description:
				"Los equipos en los que trabajan las sesiones, entre ellos Este dispositivo: quién puede usar un equipo, sus conexiones y las solicitudes HTTP enviadas desde él.",
		},
		"pi.files": {
			title: "Archivos",
			description:
				"Los archivos de un equipo desde una sesión: navegación, vistas previas, descargas y subidas, y los archivos adjuntos del cuadro de mensaje.",
		},
		"pi.git": {
			title: "Git",
			description:
				"Lee repositorios Git para el panel «Cambios»: los commits de una rama desde que se separó de la rama predeterminada, los cambios sin confirmar y sus diferencias.",
		},
		"pi.harness": {
			title: "Entorno del agente",
			description:
				"Ejecuta los agentes de una sesión y les da sus herramientas: las que añade cada tipo y las que sirven para trabajar con elementos y lugares.",
		},
		"pi.home": {
			title: "Inicio",
			description:
				"La app Inicio: en un Pi nuevo, la introducción a Pi Roam y la elección de un proveedor de modelos; después, las apps, los elementos de Global y los modelos.",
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
				"Documentos Markdown que agentes y personas editan juntos en directo, con comentarios enviados al agente de la sesión.",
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
				"Las herramientas de generación de imágenes y de clasificación de los agentes, que usan los modelos que ofrecen sus proveedores de modelos.",
		},
		"pi.onboarding": {
			title: "Construye tu Pi",
			description:
				"Un recorrido guiado por tu Pi para sus propietarios: los elementos de Global, una sesión y su agente, lo que crea el agente y tu Pi en tu teléfono. Empiézalo desde su mosaico en Inicio o con «Hacer un recorrido» en una sesión nueva de Programación.",
		},
		"pi.ports": {
			title: "Reenvíos de puerto",
			description: "Da a un programa que escucha en un puerto de un equipo su propia dirección, privada o pública.",
		},
		"pi.preferences": {
			title: "Preferencias",
			description:
				"Los ajustes propios de cada persona, como el tema y el idioma, que la acompañan en cada navegador donde inicia sesión. Los complementos pueden añadir más.",
		},
		"pi.prompt": {
			title: "Prompt",
			description:
				"Lo que llega al prompt de los agentes: instrucciones, archivos AGENTS.md, habilidades y plantillas de prompt.",
		},
		"pi.providers": {
			title: "Proveedores de modelos",
			description:
				"Inicia sesión con Pi en los modelos de un proveedor mediante una suscripción o una clave de API, o lo conecta a un endpoint compatible en cualquier dirección.",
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
			description: "Hosts SSH como equipos: sus conexiones, claves y los alias SSH de los propietarios.",
		},
		"pi.subagents": {
			title: "Subagentes",
			description:
				"Subagentes que inicia el agente de una sesión: sus tarjetas en la transcripción y el cambio a la conversación de un subagente.",
		},
		"pi.terminals": {
			title: "Terminales",
			description:
				"Los terminales de una sesión, que el daemon del equipo mantiene en ejecución, con las herramientas de terminal de los agentes.",
		},
		"pi.things": {
			title: "Espacios de trabajo",
			description:
				"Los ajustes y el uso compartido de espacios de trabajo y elementos, los diálogos para añadir, invitar, gestionar y mover, y las personas y los grupos.",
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
				"Los cambios de una sesión como revisión: la pila desde la rama base hasta la copia de trabajo, las diferencias y los comentarios entre personas y el agente. Los backends como Git vienen de otros complementos.",
		},
		"pi.translations": {
			title: "Traducciones",
			description: "Los textos de los complementos integrados en otros idiomas además del inglés.",
		},
	},
};
