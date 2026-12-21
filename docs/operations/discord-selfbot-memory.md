# Selfbot-Adapter: Speicherprofil und Cache-Grenzen

## Ausgangslage

Am 2026-12-21 belegte `simpleyth-modernization-discord-selfbot-adapter-1` nach vier Tagen 865,7 MiB RSS, davon rund 833 MiB anonymer Node-Speicher. Ein kontrollierter Neustart reduzierte den stabilisierten Wert zunächst auf rund 217 MiB. Nach etwa 82 Minuten stieg derselbe unveränderte Prozess bereits wieder auf 504.200 kB RSS / 455.664 kB Anonymous; in diesem Zeitraum liefen 67 Full-Sync-Logereignisse und 410 fehlgeschlagene Message-Catch-ups mit `Missing Access`.

## Ursache

`discord.js-selfbot-v13` hält standardmäßig bis zu 200 Nachrichten **pro Channel**. Der initiale Catch-up lädt bis zu 100 Nachrichten je zugänglichem Channel und persistiert sie anschließend in PostgreSQL, ließ sie bislang aber zusätzlich in jedem `MessageManager`-Cache jedes Selfbot-Accounts zurück. `guild.members.fetch()` füllte außerdem den unbeschränkten Member- und User-Cache. Damit war die Retention proportional zu Accounts × Guilds × Channels × Nachrichten/Mitglieder, obwohl PostgreSQL bereits die dauerhafte Datenownership übernimmt.

Die `Missing Access`-Fehler selbst besitzen keinen Retry- oder Queue-State: Der Catch-up fängt den Fehler ab, protokolliert ihn und fährt mit dem nächsten Channel fort. Nicht sichtbare Channels werden nun vor dem Fetch übersprungen. Discord-Berechtigungen werden nicht verändert.

## Implementierte Grenzen

- `MessageManager`: `maxSize = 0`; Nachrichten werden weiterhin vom Fetch zurückgegeben und vor dem Verwerfen persistiert.
- `ReactionManager` und `ReactionUserManager`: `maxSize = 0`; Reaktionen werden nicht als Laufzeitcache benötigt.
- `UserManager`: `maxSize = 1`, das eingeloggte Konto wird geschützt. Wegen des Verhaltens von `LimitedCollection` sind damit höchstens das eigene und ein transienter User gleichzeitig im Cache (maximal 2 Einträge pro Account).
- Nach erfolgreicher, dauerhafter Guild-Vollsynchronisation wird der durch `guild.members.fetch()` gefüllte Member-Cache geleert; nur das eigene Mitglied bleibt erhalten (maximal 1 Member je Guild und Account).
- Alle fünf Minuten wird ein secret-freies Profil mit RSS/Heap/External sowie Account-, Guild-, Channel-, User-, Member-, Message- und Listener-Anzahlen geschrieben. Tokens und Credentials sind nicht Bestandteil der Diagnose.

Die verbleibende Speichernutzung ist strukturell von aktiven Accounts, Guilds, Channels/Rollen und der größten gleichzeitig synchronisierten Guild abhängig. Der Full-Sync erzeugt weiterhin einen kurzzeitigen Peak, weil der vollständige Member-Snapshot vor der PostgreSQL-Persistierung vorliegen muss. Deshalb wird noch kein Docker-Memory-Limit und kein `--max-old-space-size` gesetzt. Eine harte Grenze darf erst aus dem beobachteten Full-Sync-Peak plus Reserve abgeleitet werden.

## Reproduzierbare Verifikation

1. Runtime-Image mit Node 22 bauen.
2. Die Tests `discord-event-handler.test.js`, `discord-selfbot-client-factory.test.js`, `multi-bot-manager.test.js` und `discord-selfbot-server.test.js` im Image ausführen.
3. Mit der realen Library je 10.000 Message- und User-Objekte in die konfigurierten Cache-Factories schreiben. Erwartung: Messages `0`, Users `2` (Self + transient), Reactions `0`.
4. Nach Deployment Healthcheck und Full-Sync abwarten.
5. `selfbot_memory_profile` über mindestens einen vollständigen Sync und einen Reconnect vergleichen. Message- und Member-Zähler müssen nach Abschluss an den oben beschriebenen Grenzen bleiben; Listenerzahlen dürfen bei Reconnects nicht monoton steigen.

## Produktive Verifikation am 2026-12-21

Der Adapter wurde isoliert neu gebaut und neu erstellt; Datenbank und andere Services blieben unangetastet. Der Healthcheck wechselte auf `healthy`, es gab keinen Container-Restart, keine OOM-Markierung und keinen Full-Sync-Fehler.

Messreihe nach dem kontrollierten Reconnect:

- nach rund 2 Minuten: 212,4 MiB laut cgroup, 246.524 kB Prozess-RSS / 186.312 kB Anonymous;
- erster Runtime-Messpunkt: 176.046.080 Bytes RSS, 0 gecachte Nachrichten und 2 User je Account;
- nach rund 10 Minuten während des größten laufenden Guild-Syncs: 220,8 MiB laut cgroup; 10.215 Member dieses Guilds transient im Cache, weiterhin 0 Nachrichten und 2 User;
- nach rund 15 Minuten, weiterhin im selben Full-Sync: 239,3 MiB laut cgroup / 275.095.552 Bytes Runtime-RSS; 10.331 transiente Member, weiterhin 0 Nachrichten, 2 User und konstante 20 Listener je Account.

Damit ist der Full-Sync-Peak sichtbar und die vorherige dauerhafte Message-/User-Retention reproduzierbar beseitigt. Der Member-Peak bleibt absichtlich proportional zur größten gleichzeitig synchronisierten Guild und wird nach erfolgreicher Persistierung gesweept.

## Rollback

Nur die vier Adapter-Quelldateien auf den vorherigen Commit zurücksetzen, das Selfbot-Image neu bauen und ausschließlich `discord-selfbot-adapter` neu erstellen. Datenbankschema, Credentials und andere Services sind nicht betroffen.
