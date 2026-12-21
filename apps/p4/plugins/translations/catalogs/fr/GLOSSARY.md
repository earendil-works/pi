# French: style and glossary

How the French catalogs (`fr`) read, so every catalog reads as one app: the first pass an agent writes, the texts an
agent adds with a new key, and a translator's corrections all follow it. A term it lacks: choose the most common French
software term (as in France), use it everywhere, and add it here in the same change. The README's "Translating" says
how the work goes.

## Style

- **Address:** `vous` (`vos paramètres`, `Conservez votre clé de récupération`).
- **Labels** (buttons, menu items, tick labels, titles): infinitive or noun, sentence case, no full stop: `Save` →
  `Enregistrer`, `Sign out` → `Se déconnecter`, `Delete session` → `Supprimer la session`.
- **Sentences** end with a full stop. French typography: a narrow no-break space (`\u202f`) before `?`, `!`, `;` and
  a no-break space (`\u00a0`) before `:` and inside `« … »`, written as those characters, never a plain space.
- **Quotes:** `« … »` (`Supprimer « ${name} » ?`). Ellipsis: `…`. Apostrophe: `’`.
- **Gender:** prefer neutral wording for people (`la personne`, `qui`); no inclusive dots (`utilisateur·rice`).
- **Kept as is:** product and protocol names and code: Pi, Pi Roam, Radius, MCP, SSH, Git, GitHub, npm, Node,
  AGENTS.md, JSON, URL, HTTP, API, OAuth; file names, commands, anything in backticks; keyboard keys.
- **Placeholders:** every `${…}` of the English stays, its expression unchanged; move it where French word order needs
  it. A sentence is one message with its values as parameters (a card's verb takes its object: `Opened by ${person}` →
  `Ouvert par ${person}`); where the code still builds a text from pieces in English order, phrase each piece to read
  whole and report it, never a dangling label.
- **Counts:** singular and plural as a function (`count <= 1 ? "1 jour" : \`${formatNumber(count)} jours\``: French
  takes the singular for 0 and 1), numbers through `formatNumber`.
- **Dates, times, money, bytes:** the same helpers and `Intl` options as the German catalog;
  `toLocaleString("de")` there becomes `toLocaleString("fr")`.
- **Cards** (a tool call's line): past participle for done, a noun for under way, no `…` where the English has
  none (`Tableau créé` / `Création du tableau`, `Activation de ${plugin}`); `en cours` only where the noun alone
  would read as a label (`Dessin en cours sur le tableau`). A count of one takes no article, as a label:
  `Fichier lu` / `3 fichiers lus`.
- **Ellipsis:** `…` exactly where the English has one (`Loading…` → `Chargement…`, `Searching…` → `Recherche…`).
- **yet / now:** `yet` → `pour l’instant` (`Rien ici pour l’instant.`); `now` (for the time being) → `pour le
  moment` (`La machine est injoignable pour le moment.`).
- **Here and below:** `ici et en dessous`; the tools' Disabled line: `Désactivé ici : les agents d’ici et en dessous
  n’ont aucun outil de …`.
- **States vs outcomes:** a lasting state reads `en échec` / `En échec` (a plugin, a group of subagents), an outcome
  or a status label `Échec`; a state adjective agrees with what it describes (`Prête` for a machine, `Prêt` for a
  Pi or a host, `Résolue` for a request, `Résolu` for a comment, `Appliquées` for plugin changes); a group heading
  takes the plural (`Terminés`).

## Glossary

| English | French | Notes |
| --- | --- | --- |
| Pi | Pi (le Pi) | never translated |
| Global (the top place) | Global | |
| workspace; place (a workspace or Global) | espace de travail; emplacement | |
| location (a machine and a folder) | lieu de travail | |
| project; session | projet; session | |
| thing | élément | anything kept in a place |
| kind (of thing); configuration | type; configuration | |
| agent; main agent; subagent | agent; agent principal; sous-agent | |
| agent network; Agent to agent | réseau d’agents; D’agent à agent | |
| person, people; member; owner; group | personne, personnes; membre; propriétaire; groupe | |
| role; Viewer / Participant / Editor / Admin | rôle; Lecteur / Participant / Éditeur / Administrateur | |
| tick (one right) | droit | |
| Read / Write / Use / Edit (ticks) | Lire / Écrire / Utiliser / Modifier | |
| Make / Move / Rename / Share / Disable (ticks) | Créer / Déplacer / Renommer / Partager / Désactiver | |
| Present (tick) | Présent | |
| Request; Inbox | demande; Boîte de réception | |
| elevation; Take back | élévation; Retirer | ask for Admin: demander les droits d’administrateur |
| Private | Privé | |
| Override here / Disable here / Enable here | Remplacer ici / Désactiver ici / Activer ici | |
| Disabled here: … (a state line) | Désactivé ici : … | |
| Settings; preferences; Defaults | Paramètres; Préférences; Valeurs par défaut | |
| Instructions; Skills; Prompt templates | Instructions; Compétences; Modèles de prompt | |
| tool; Coding tools; code mode | outil; Outils de programmation; mode code | |
| model; provider | modèle; fournisseur | |
| key (API key); SSH key | clé; clé | |
| API key | clé d’API | lowercase inside a line (`Connecté · clé d’API`); `l’accès à l’API` |
| key (on a keyboard); keyboard shortcuts | touche; raccourcis clavier | `Change keys…` → `Modifier les raccourcis…` |
| logins (saved credentials) | identifiants | the backup's and the vault's; a sign-in is a `connexion` |
| plugin; Apply; Restart | plugin; Appliquer; Redémarrer | |
| sign in; sign out; a sign-in; invite | se connecter; se déconnecter; connexion; inviter | |
| machine; This device; server | machine; Cet appareil; serveur | |
| folder; file; path | dossier; fichier; chemin | |
| terminal; port forward | terminal; redirection de port | |
| conversation; transcript; message; mention | conversation; transcription; message; mention | |
| run; turn; context; compaction | exécution; tour; contexte; compactage | |
| document; widget; board; board items | document; widget; tableau; éléments du tableau | |
| backup; recovery key; secret; vault | sauvegarde; clé de récupération; secret; coffre | |
| archive; restore; pin | archiver; restaurer; épingler | |
| search; filter | rechercher; filtrer | |
| repository; branch; commit; diff; comment | dépôt; branche; commit; différences; commentaire | |
| app; view; pane; tab | app; vue; panneau; onglet | |
| theme: System / Light / Dark; Browser language | Système / Clair / Sombre; Langue du navigateur | |
| New / Add / Remove / Delete | Nouveau / Ajouter / Retirer / Supprimer | |
| Cancel / Close / Back / Done / Retry | Annuler / Fermer / Retour / Terminé / Réessayer | |
| Copy / Copied; Loading…; Show more | Copier / Copié; Chargement…; Afficher plus | |
| You (an author, a presence name) | Vous | `${name} (vous)` |
| policy; device policy | stratégie; stratégie de l’appareil | |
| Work (the tick on a machine) | Travailler | |
| New ${kind} (a kind's title inserted) | Créer : ${kind} | no gender to agree with |
| request (to a provider, a model) | requête | an inbox request is a demande |
| request states | Résolue, Refusée, Expirée, Retirée, Fermée | feminine, as demande |
| handoff; compact | passation; compacter | |
| thinking level | niveau de réflexion | |
| upload | importer, import | a file from the browser into Pi (`Import de ${name}`, never `importation`) |
| upload (to a backup target) | envoi, envoyer | `L’envoi a échoué.` |
| sign in over SSH | s’authentifier | connexion is the connection there |
| cards under way | a noun, no `…` (`Activation de ${plugin}`) | see Style, Cards |
| Here now (who has a place open) | Ici en ce moment | not `Présent`, the tick |
| plugin changes | modifications de plugins | `Appliquer les modifications de plugins` |
| elevated (a role's line) | élévation accordée ici par …; élévation | never `élevé` |
| a setting (one) | paramètre | Settings: Paramètres; `Set a session's inbox` (a card): `régler` |
| Remove (a thing or place: it is deleted) | Supprimer, suppression | Remove from a list or a group: Retirer |
| Clear | Effacer (`Tout effacer`); Vider (a board) | |
| Not available; Unavailable | Non disponible; Indisponible | |
| Home (the start app); Home (a user's folder) | Accueil; Dossier personnel | |
| Cache reads / writes | Lectures du cache / Écritures du cache | |
| Nothing archived. | Rien n’est archivé. | |
| Running (a status); Running (a terminal) | En cours; En cours d’exécution | |
| Retry; Retrying | Réessayer; Nouvelle tentative | `Réessayer l’import de ${name}` |
| switch (a toggle row) | option | never interrupteur |
| Load more | Charger plus | Show more stays Afficher plus |
| Unknown (status); tokens; uncommitted | Inconnu; tokens; non commitées | |
| key (bound to a command) | raccourci | a physical key stays touche |
| Admin, the rungs, Private in a sentence | lowercase, agreeing (`administrateurs`, `privée`) | capitalized only as labels (`mode Privé`) |
| a session's inbox (who may message it) | réception des messages d’une session | its label: `Messages des autres sessions`; cards: `Réglage de la réception des messages d’une session`; never boîte de réception (the requests' Inbox) |
| Needs you to sign in; now (under a minute) | Connexion requise; à l’instant | |
| Agents' Admin lines | `Accordés par …` | agrees with droits d’administrateur |
| New (+ New) | Créer (`Créer ici`, `Créer dans ${name}`) | |
| kept (from a config file) | maintenu | |
| Approved (a request); Answered (a request state) | accordé; Résolue | |
| turn a plugin on or off; switched | activer / désactiver; activé ou désactivé | never basculer |
| Policy (the owner's page); Start app; tour | Stratégie; App de démarrage; Visite guidée | |
| Set the home (the default app, a tick) | Définir l’app de démarrage | not accueil (the Home app) |
| This device inside a sentence | « Cet appareil » | the machine's name; bare as a label or a title (`Cet appareil`) |
| a pane's name inside a sentence | no quotes (`le panneau Terminaux`, `le panneau Modifications`) | |
| Model tools | Outils de modèles | `aucun outil de modèles` |
| Try signing in again (after a failed attempt) | Réessayez de vous connecter. | `Reconnectez-vous` only where a sign-in ended or must be made again |
| Showed / Shown (cards) | affiché (`Élément affiché`, `Contenu affiché`) | as Showing: `Affichage`; never montré |
| ${title} didn't work (a command) | « ${title} » n’a pas fonctionné | a command's title is an infinitive phrase |
| Pi on a machine (the installed software) | la version de Pi sur la machine | `Mettez-la à jour`; le Pi stays the installation |
| Backed up (a backup state) | À jour | the same key for sessions and for the Pi |
| Detached (Git) | HEAD détachée | |
| config syntax (`<kind>:<key>`) | kept as written | |
| register | cela, never ça | `Cela ne fonctionne pas ?` |
