# Spanish: style and glossary

How the Spanish catalogs (`es`) read, so every catalog reads as one app: the first pass an agent writes, the texts an
agent adds with a new key, and a translator's corrections all follow it. One Spanish for Spain and Latin America:
neutral words understood in both (`computadora` and `ordenador` both avoided: `equipo`; `archivo`, not `fichero`). A
term it lacks: choose the most common neutral software term, use it everywhere, and add it here in the same change.
The README's "Translating" says how the work goes.

## Style

- **Address:** `tú` (`tus ajustes`, `Guarda tu clave de recuperación`), never `vos` or `usted`.
- **Labels** (buttons, menu items, tick labels, titles): infinitive or noun, sentence case, no full stop: `Save` →
  `Guardar`, `Sign out` → `Cerrar sesión`, `Delete session` → `Eliminar sesión`.
- **Sentences** end with a full stop; questions and exclamations open with `¿` / `¡`. An English colon joining two
  clauses stays a colon, the word after it lowercase unless it starts a full sentence.
- **Quotes:** `«…»` (`¿Eliminar «${name}»?`). Ellipsis: `…`.
- **Gender:** avoid gendered forms for people where a neutral one exists (`la persona`, `quien`); a role name keeps
  the masculine generic only where nothing neutral reads well.
- **Kept as is:** product and protocol names and code: Pi, Pi Roam, Radius, MCP, SSH, Git, GitHub, npm, Node,
  AGENTS.md, JSON, URL, HTTP, API, OAuth; file names, commands, anything in backticks; keyboard keys.
- **Placeholders:** every `${…}` of the English stays, its expression unchanged; move it where Spanish word order needs
  it. A sentence is one message with its values as parameters (a card's verb takes its object: `Opened by ${person}` →
  `Abierto por ${person}`); where the code still builds a text from pieces in English order, phrase each piece to read
  whole and report it, never a dangling label.
- **Counts:** singular and plural as a function (`count === 1 ? "1 día" : \`${formatNumber(count)} días\``), numbers
  through `formatNumber`.
- **Dates, times, money, bytes:** the same helpers and `Intl` options as the German catalog;
  `toLocaleString("de")` there becomes `toLocaleString("es")`.
- **Past events:** the preterite, not the present perfect, for what failed or could not be done: `Couldn't …` →
  `No se pudo …` (`No se pudieron …`), `… failed` → `… falló`, `what went wrong` → `qué falló`; a card or short status
  line: `Error al …` (`Upload failed` → `Error al subir`). `yet` → `aún`, never `todavía`.
- **Cards** (a tool call's line): past participle or verb for done, gerund for under way (`Tablero creado` /
  `Creando tablero`).

## Glossary

| English | Spanish | Notes |
| --- | --- | --- |
| Pi | Pi (el Pi) | never translated |
| Global (the top place) | Global | |
| workspace; place (a workspace or Global) | espacio de trabajo; lugar | |
| location (a machine and a folder) | ubicación | |
| project; session | proyecto; sesión | |
| thing | elemento | anything kept in a place |
| kind (of thing); configuration | tipo; configuración | |
| agent; main agent; subagent | agente; agente principal; subagente | |
| agent network; Agent to agent | red de agentes; De agente a agente | |
| person, people; member; owner; group | persona, personas; miembro; propietario; grupo | |
| role; Viewer / Participant / Editor / Admin | rol; Lector / Participante / Editor / Administrador | |
| tick (one right) | permiso | |
| Read / Write / Use / Edit (ticks) | Leer / Escribir / Usar / Editar | |
| Make / Move / Rename / Share / Disable (ticks) | Crear / Mover / Renombrar / Compartir / Desactivar | |
| Present (tick) | Presente | |
| Request; Inbox | solicitud; Bandeja de entrada | |
| elevation; Take back | elevación; Retirar | ask for Admin: solicitar permisos de administrador |
| Private | Privado | |
| Override here / Disable here / Enable here | Sustituir aquí / Desactivar aquí / Activar aquí | |
| Disabled here: … (a state line) | Desactivado aquí: … | |
| Settings; preferences; Defaults | Ajustes; Preferencias; Valores predeterminados | |
| Instructions; Skills; Prompt templates | Instrucciones; Habilidades; Plantillas de prompt | |
| tool; Coding tools; code mode | herramienta; Herramientas de programación; modo código | |
| model; provider | modelo; proveedor | |
| key (API key); SSH key | clave; clave | |
| plugin; Apply; Restart | complemento; Aplicar; Reiniciar | |
| sign in; sign out; a sign-in; invite | iniciar sesión; cerrar sesión; inicio de sesión; invitar | |
| machine; This device; server | equipo; Este dispositivo; servidor | |
| folder; file; path | carpeta; archivo; ruta | |
| terminal; port forward | terminal; reenvío de puerto | |
| conversation; transcript; message; mention | conversación; transcripción; mensaje; mención | |
| run; turn; context; compaction | ejecución; turno; contexto; compactación | |
| document; widget; board; board items | documento; widget; tablero; elementos del tablero | |
| backup; recovery key; secret; vault | copia de seguridad; clave de recuperación; secreto; almacén | |
| archive; restore; pin | archivar; restaurar; fijar | |
| search; filter | buscar; filtrar | |
| repository; branch; commit; diff; comment | repositorio; rama; commit; diferencias; comentario | |
| app; view; pane; tab | app; vista; panel; pestaña | |
| theme: System / Light / Dark; Browser language | Sistema / Claro / Oscuro; Idioma del navegador | |
| New / Add / Remove / Delete | Nuevo / Añadir / Quitar / Eliminar | |
| Cancel / Close / Back / Done / Retry | Cancelar / Cerrar / Atrás / Listo / Reintentar | |
| Copy / Copied; Loading…; Show more | Copiar / Copiado; Cargando…; Mostrar más | |
| You (an author, a presence name) | Tú | `${name} (tú)` |
| policy; device policy | política; política del dispositivo | |
| Work (the tick on a machine) | Trabajar aquí | |
| start a session | empezar una sesión | iniciar sesión is signing in |
| New ${kind} (a kind's title inserted) | Nuevo elemento: ${kind} | no gender to agree with |
| request (to a provider, a model) | solicitud | the inbox's request too |
| handoff; compact | traspaso; compactar | |
| thinking level | nivel de razonamiento | |
| cost | costo | |
| terminal | el terminal | masculine |
| inbox states | Resuelta, Rechazada, Caducada, Retirada, Cerrada | feminine, as solicitud |
| here and below (places) | aquí y en los lugares inferiores | `los agentes de aquí y de los lugares inferiores`; never `de debajo`, `niveles inferiores` |
| Try again. / This can't be undone. | Vuelve a intentarlo. / No se puede deshacer. | |
| Nothing here yet. | Aún no hay nada aquí. | |
| Failed (a state) | Con errores; Fallido/Fallida; Error | a plugin's or an apply's line; agreeing with its noun (session, subagents); a call's outcome |
| Being applied / Being checked | Aplicando / Comprobando | |
| Check for updates: Check now / Checking… | Buscar ahora / Buscando… | Check again (anything else): Volver a comprobar / Comprobando… |
| Replace | Reemplazar | Sustituir is Override |
| Clear | Borrar; Vaciar | a field, a search, a choice; a board |
| upload (verb; noun) | subir; subida | The upload failed: Error al subir. |
| reload | recargar | never volver a cargar |
| logins (stored credentials) | credenciales | inicio de sesión is a sign-in |
| Not signed in; End sign-ins | Sesión no iniciada; Cerrar sesión en todos los dispositivos | |
| plugin source | fuente (de complementos) | never origen |
| No model (a row) | Sin modelo | |
| Agent tools (a heading) | Herramientas de los agentes | |
| Home (a machine's folder; the app) | Carpeta personal; Inicio | |
| Yours | Tuyos / Tuyas | agrees with what it labels (complementos; teclas, habilidades) |
| changed meanwhile (a state) | ha cambiado mientras tanto | things that failed or ended take the preterite (cambió, terminó) |
| … by itself | automáticamente | never "por sí solo" |
| here or above (places) | de este lugar o de uno superior | |
| composer; Clear all | cuadro de mensaje; Borrar todos | |
| Start app; set the start app | App de inicio; Elegir la app de inicio | |
| kept from a file | mantener (`Lo mantiene pi.json`) | |
| Private in a sentence | capitalized and agreeing: `sigue siendo Privado` | |
| the top of this Pi | el nivel superior de este Pi | never "raíz" |
| Managed by <provider> | Se gestiona en <provider> | |
| make/is Admin | dar/tener permisos de administrador | participles agree with permisos |
| a switch, option, button or pane named in a sentence | «…» | `con «Iniciar sesión»`, `el panel «Cambios»`; Este dispositivo stays unquoted |
| run summary parts | object first, then the participle (`web_fetch usado 3 veces`) | |
| count of failed calls; code mode budget | `1 error / N errores`; límite de salida | |
| keyboard shortcuts; one key | atajos de teclado; tecla | |
| folds of things in the rail | plural (`Heredados`, `Desactivados`) | |
| inbox (a session's: who may message it) | recepción de mensajes | its setting's label: Mensajes de otras sesiones; never Bandeja de entrada (the requests') nor buzón |
| docs (Pi Roam's documentation) | documentación | documento is a Markdown document |
| id | ID | `ID de la sesión`, `El ID del modelo` |
| keyboard keys | Shift, Ctrl, Alt, Esc, Tab | as is, never Mayús (`Shift+clic`) |
| unseen (screen-reader text after a tab's title) | con novedades | no gender to agree with |
| … for new sessions | … para las sesiones nuevas | |
| reach (a host; this Pi) | conectar(se) con; acceder a | never llegar a |
