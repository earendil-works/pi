# German: style and glossary

How the German catalogs read, so every catalog reads as one app: the texts an agent adds with a new key and a
translator's corrections both follow it. A term it lacks: take the one the catalogs already use (search
`catalogs/de/`), else the most common German software term; use it everywhere and add it here in the same change. The
README's "Translating" says how the work goes.

## Style

- **Address:** du, lowercase (`deine Einstellungen`, `Bewahre deinen Wiederherstellungsschlüssel sicher auf`).
- **Labels** (buttons, menu items, tick labels, titles): infinitive or noun, no full stop: `Save` → `Speichern`,
  `Sign out` → `Abmelden`, `Delete session` → `Sitzung löschen`.
- **Sentences** end with a full stop; an English colon joining two clauses stays a colon, the word after it
  capitalized when it starts a sentence: `Teil dieses Arbeitsbereichs: Kann nicht entfernt oder verschoben werden.`
- **Quotes:** „…“ (`Nachrichten nach „${query}“ durchsuchen`). Ellipsis: `…`, right after the word, no space
  (`Wird geladen…`).
- **Progress** (`Loading…`, `Connecting…`): passive, `Wird geladen…`, `Verbindung wird hergestellt…`,
  `Modelle werden geladen…`; never `Lädt…` or `Verbinde…`.
- **Try again:** `Versuche es erneut.`; `Try again in a moment` → `Versuche es gleich erneut.`; `later` →
  `Versuche es später erneut.` (never `Versuch es`, never `noch einmal`).
- **Show / Hide** labels: `… anzeigen` / `… ausblenden` (`Mehr anzeigen`, `Diff anzeigen`); `Show things to people` →
  `Personen Dinge zeigen`. Ticks `See …` → `Ansehen, …`. `Choose` / `Pick` labels → `… auswählen` (sentences: `Wähle …`).
  `Expand` / `Collapse` → `Ausklappen` / `Einklappen`.
- **Set by:** `Set by device policy` → `Von der Geräterichtlinie festgelegt` (`von`, not `durch`; `festgelegt`, not
  `gesetzt`); `Set in pi.json` → `In pi.json festgelegt`.
- **Kept as is:** product and protocol names and code: Pi, Pi Roam, Radius, MCP, SSH, Git, npm, AGENTS.md, JSON, URL,
  file names, commands, anything in backticks; established loanwords the catalogs use: Plugin, Agent, Subagent, Skills,
  Widget, Board, Terminal, App, Token, Prompt.
- **Placeholders:** every `${…}` of the English stays, its expression unchanged; move it where German word order needs
  it.
- **Counts:** singular and plural as a function: `(count: number) => (count === 1 ? "1 Tag" : \`${count} Tage\`)`;
  numbers through `formatNumber`, so they get German separators.
- **Dates, times, money, bytes:** `formatTime`, `formatNumber`, `formatBytes` with `Intl` options, as the catalogs do
  (`03.11.2026, 14:05`, `12,40 $`).

## Glossary

| English | German | Notes |
| --- | --- | --- |
| Pi | Pi (das Pi) | never translated; `dieses Pi`, `das Pi`, never `dieser Pi` |
| Global | Global | |
| workspace | Arbeitsbereich | |
| place (a workspace or Global) | Ort | |
| project | Projekt | |
| session | Sitzung | |
| thing | Ding | `Make a thing` → `Ein Ding erstellen` |
| kind (of thing) | Art | `All kinds` → `Alle Arten`, `this kind` → `diese Art`; never Typ (that is `type`) |
| agent; main agent; subagent | Agent; Hauptagent; Subagent | |
| Agent to agent | Agent zu Agent | |
| person, people | Person, Personen | never Leute, Menschen |
| owner | Eigentümer | never Besitzer, Inhaber; only Session Info's task table says `Besitzer` (a task's owning task) |
| group | Gruppe | |
| role | Rolle | |
| Viewer / Participant / Editor / Admin | Betrachter / Teilnehmer / Bearbeiter / Admin | |
| Read / Write / Use / Edit (ticks) | Lesen / Schreiben / Verwenden / Bearbeiten | |
| Make / Move / Disable / Rename / Share (ticks) | Erstellen / Verschieben / Deaktivieren / Umbenennen / Teilen | Share is `Teilen` everywhere, its dialog „Teilen“ (`Zurück zu „Teilen“`) |
| Present (tick) | Anwesend | |
| request; Inbox | Anfrage; Posteingang | never Bitte; the tick `Request` → `Anfragen` (verb) |
| elevated (Admin for a while); Take back | erhoben; Zurücknehmen | |
| Private | Privat | |
| Override here / Disable here / Enable here | Hier überschreiben / Hier deaktivieren / Hier aktivieren | |
| Settings; preferences | Einstellungen; Präferenzen | |
| Session defaults | Sitzungsvorgaben | |
| Instructions; Skills; Prompt templates | Anweisungen; Skills; Prompt-Vorlagen | |
| tool; Coding tools | Werkzeug; Coding-Werkzeuge | never Programmierwerkzeuge |
| model; provider | Modell; Anbieter | |
| plugin; Apply; Restart | Plugin; Anwenden; Neu starten | |
| sign in; sign out; invite | Anmelden; Abmelden; Einladen | |
| machine; This device | Rechner; Dieses Gerät | never Maschine; the English `computer` → Computer, `device` → Gerät |
| folder; file | Ordner; Datei | |
| terminal; port forward | Terminal; Portweiterleitung | |
| conversation; transcript | Unterhaltung; Unterhaltung | never Gespräch, Verlauf; `conversation history` → `Verlauf der Unterhaltung` |
| message; mention | Nachricht; Erwähnung | |
| document; widget; board | Dokument; Widget; Board | |
| backup; recovery key | Sicherung; Wiederherstellungsschlüssel | |
| archive; restore; pin | Archivieren; Wiederherstellen; Anheften | |
| changes (Git) | Änderungen | |
| theme; Browser language | Farbschema; Browsersprache | |
| Add / Remove / Delete | Hinzufügen / Entfernen / Löschen | |
| Cancel / Close / Back / Done | Abbrechen / Schließen / Zurück / Fertig | |
| Copy / Copied; Retry | Kopieren / Kopiert; Erneut versuchen | |
| Home (the start page); home (folder) | Startseite; Benutzerordner | never `Home` |
| location (where a session works: machine and folder) | Arbeitsort | `Ort` is a place |
| default; Session defaults | Standard (`Standardmodell`, `Standardwerte`); Sitzungsvorgaben | never Voreinstellung |
| make (things, sessions, plugins); make (files, folders) | erstellen; anlegen | |
| upload; download | hochladen, das Hochladen; herunterladen | never Upload, Download |
| update (noun); update (verb) | Update (`Plugin-Updates`); aktualisieren | never Aktualisierung |
| Refresh; Reload | Aktualisieren; Neu laden | |
| Unavailable; Ready | Nicht verfügbar; Bereit | |
| State, Status | Status | a widget's stored state: Zustand |
| Here now (presence) | Gerade hier | |
| stop (an agent, a session, a run); Stopped | stoppen; Gestoppt | a halted process or view (backup, page): angehalten |
| resolve, Resolved (threads, requests); Closed | erledigen, Erledigt; Abgeschlossen | a port forward: Geschlossen |
| approve; decline | bestätigen; ablehnen | |
| compact, compaction; summary | zusammenfassen, Zusammenfassen; Zusammenfassung | never verdichten |
| reasoning (a model's, its tokens); thinking, thinking level | Reasoning; Denken, Denkstufe | |
| token, tokens | Token, Token | |
| policy; device policy | Richtlinie; Geräterichtlinie | |
| trust (a host key) | vertrauen (`Vertraue ihm`) | never bestätigen |

| Admin (the elevation, in sentences); ask for | Admin-Rolle; anfragen | `Admin-Rolle anfragen`; never `um … bitten` |
| key (a shortcut in the keys editor); keys pressed | Tastenkürzel; Tasten | |
| agent network; run (the agent's work) | Agentennetz; Lauf | |
| queue / steer (send) | Einreihen / Steuern; `Eingereiht` | |
| scratch folder; Inherit things | Scratch-Ordner; „Dinge erben“ | quoted in sentences |
| trusted (a key) | vertraut | never vertrauenswürdig |
| pane; tour; docs; changelog | Bereich; Tour; Dokumentation; Änderungsprotokoll | Dokument is the document kind |
| Check (for updates); pinned (a version) | prüfen; fixiert | |
| vault; migrate vault; rotate key | Tresor; Tresor wechseln; Schlüssel erneuern | |
| saved secrets; stored logins | Zugangsdaten; Anmeldungen | |
| Set by ${who} | von ${who} festgelegt | the value in the dative |
| The details say what went wrong | Die Details zeigen, was schiefging. | |
| remove from Radius; removed at Radius | aus Radius entfernen; bei Radius entfernt | |
| Work (machine tick, in text) | „Hier arbeiten“ auf „Dieses Gerät“ | |
| switch plugins (cards); parent folders; output limits; Pending | umschalten; übergeordnete Ordner; Ausgabegrenzen; Ausstehend | |
| anyone on this machine | jeder auf diesem Rechner | never jeder Benutzer |
| a session's inbox (agent to agent: who may message it) | Nachrichtenempfang (`Nachrichtenempfang einer Sitzung festgelegt`) | its Settings row „Nachrichten anderer Sitzungen“; never Posteingang (that is the requests' Inbox) |
| kept (by pi.json, a policy) | verwaltet (`Von pi.json verwaltet.`) | never gehalten |
| range (of revisions, Changes pane); span | Auswahl; Spanne | never Bereich (that is a pane) |
| Settled (a request answered elsewhere) | Erledigt | `Closed` stays Abgeschlossen |
| cache reads / cache writes | Cache-Lesezugriffe / Cache-Schreibzugriffe | |
| thousands, short (tokens, dollars) | Tsd. (`128 Tsd.`, `1,2 Tsd. $`); millions Mio. | Intl's German compact form writes thousands in full |
| Show me around (the tour's chip) | Tour starten | |
| somewhere to work (the machine, in the tour) | Arbeitsplatz | `Ort` is a place |
| a raw English value in a text (a model `type`) | `Modelle vom Typ ${type}` | never a compound with it (`${type}-Modelle`) |

Never start a sentence with Sie/Ihr meaning "they"/"their": it reads as the formal address. Ask someone for something:
"Frag … nach …".
