# kw.media Stream-Tools: IRC-WebSocket-Hand-off für Claude

> **Interne Integrationsbeschreibung für kw.media.** Dieses Dokument beschreibt einen Partneranschluss und ist **kein öffentlicher SimpleYTH-API-Vertrag**. Die allgemeine REST-API steht getrennt in `docs/live-chat-api.md`.

## Zweck

Die browserbasierten kw.media-Stream-Tools können Chat-Ereignisse von SimpleYTH so lesen, als kämen sie vom Twitch-Chat. Der Anschluss spricht deshalb einen kleinen, Twitch-IRC-kompatiblen Teil über einen Raw-WebSocket.

SimpleYTH kann YouTube- und Twitch-Chat liefern. Discord ist ein unterstützter SimpleYTH-Dienst, wird in dieser ersten kw.media-Integration jedoch **nicht** als Chatquelle ausgeliefert. Die Tools dürfen daher nur mit den Ereignissen von `youtube` und `twitch` rechnen.

## Zugang und Sicherheit

- Verwende den **bestehenden SimpleYTH API-Key** des Streamer-Accounts. Es gibt keinen separaten kw.media-Login und keinen Key in der URL.
- Der API-Key wird nach dem WebSocket-Connect ausschließlich als `PASS <API-KEY>` gesendet.
- Der Key wird serverseitig gegen die vorhandene `syth_api_key`-Tabelle geprüft. Ein widerrufener oder unbekannter Key erhält keinen Zugriff.
- Der Zugriff ist an den SimpleYTH-Account gebunden: Ein Tool kann nur Chat von Kanälen dieses Accounts abonnieren.
- API-Keys niemals in URLs, Browser-Konsole, Screenshots, Logs oder Fehlermeldungen ausgeben.
- Die WebSocket-URL muss in Produktion `wss://` verwenden. Die endgültige Domain/Pfad-Kombination wird von SimpleYTH separat bereitgestellt.

## Verbindung herstellen

1. Öffne den von SimpleYTH bereitgestellten Raw-WebSocket-Endpunkt.
2. Sende die folgenden IRC-Zeilen, jeweils mit `\r\n` abgeschlossen. Mehrere Zeilen in einem WebSocket-Frame sind erlaubt.
3. Warte auf `ROOMSTATE`, bevor das Tool „verbunden“ anzeigt.

```text
CAP REQ :twitch.tv/tags twitch.tv/commands
PASS <SIMPLEYTH_API_KEY>
NICK justinfan12345
JOIN #<KANAL>
```

`CAP REQ` und `NICK` dürfen wie beim Twitch-Client gesendet werden; SimpleYTH akzeptiert sie, benötigt ihre Werte aber nicht.

`JOIN` dient zur Auswahl eines Kanals. Bei einem Account mit genau einem verbundenen YouTube-/Twitch-Kanal wird dieser verwendet. Bei mehreren Kanälen muss `<KANAL>` exakt entweder der gespeicherten Kanal-ID oder dem gespeicherten Kanalnamen entsprechen (Groß-/Kleinschreibung wird ignoriert; führendes `#` wird ignoriert).

Beispiel:

```js
const socket = new WebSocket("wss://<von-simpleyth-erhaltene-adresse>");

socket.addEventListener("open", () => {
  socket.send("CAP REQ :twitch.tv/tags twitch.tv/commands\r\n");
  socket.send("PASS " + apiKey + "\r\n");
  socket.send("NICK justinfan12345\r\n");
  socket.send("JOIN #MeinKanal\r\n");
});
```

## Antworten von SimpleYTH

### Erfolgreiche Verbindung

Innerhalb von acht Sekunden nach gültigem `PASS` und `JOIN` kommt:

```text
:tmi.simpleyth ROOMSTATE #meinkanal
```

Erst danach ist der Chat aktiv. Beim Join wird **keine Historie** geschickt. Das verhindert, dass alte Nachrichten als neue Votes, Commands oder Bingo-Einträge wirken.

### Neue Chatnachricht

Neue Nachrichten werden als IRC-`PRIVMSG` gesendet:

```text
@badges=moderator/1,subscriber/1;display-name=Beispiel\sName;id=LCC.bbb222;user-id=UCbbbbbbbbbbbbbbbbbbbbbb :beispielname!beispielname@youtube PRIVMSG #meinkanal :!tod
```

Verfügbare Felder:

| Teil | Bedeutung |
| --- | --- |
| `user-id` | stabile Provider-User-ID (bei YouTube typischerweise `UC…`) |
| `display-name` | Provider-Anzeigename, IRC-escaped (`\s` für Leerzeichen) |
| Prefix-Login | normalisierter Provider-Handle; falls kein Handle verfügbar ist, ein stabiler Fallback aus der User-ID |
| `id` | Provider-Nachrichten-ID |
| `badges` | `broadcaster/1`, `moderator/1`, `subscriber/1`, sofern SimpleYTH die Rolle kennt |
| Text nach ` :` | Chattext; keine Chat-Historie |

Die Tools sollen unbekannte Tags ignorieren und fehlende Rollen nicht erraten.

### Fehler und Status

Bei einer fehlenden oder ungültigen Authentifizierung:

```text
:tmi.simpleyth NOTICE * :Login authentication failed
```

Bei nicht passendem oder nicht berechtigtem Kanal:

```text
:tmi.simpleyth NOTICE * :Chat unavailable: invalid channel
```

Bei temporärem Serverfehler:

```text
:tmi.simpleyth NOTICE * :Chat unavailable: internal error
```

Der Socket bleibt nach einer `NOTICE` offen. Das Tool darf die Meldung zeigen und später mit einem neuen `JOIN` erneut versuchen.

### Keepalive

SimpleYTH sendet regelmäßig:

```text
PING :tmi.simpleyth
```

Antworte darauf:

```text
PONG :tmi.simpleyth
```

## Plattformgrenzen für Release 1

- **YouTube:** Textnachrichten und Text enthaltende Super Chats/Milestone-Chats werden als `PRIVMSG` geliefert.
- **Twitch:** Textnachrichten werden geliefert. Rollen und Handles werden nur verwendet, wenn sie vom bestehenden Twitch-Ingest verlässlich gespeichert sind.
- **Discord:** nicht Teil dieses Tool-Anschlusses in Release 1.
- Einzelne YouTube-Löschungen können nicht zuverlässig in Echtzeit erkannt werden. Verlasse dich nicht auf `CLEARMSG`.
- YouTube-Bans/Timeouts werden in Release 1 nicht als verlässliches `CLEARCHAT` versprochen.
- Nachrichten aus mehreren gleichzeitig laufenden Übertragungen werden nicht in denselben Tool-Stream gemischt: Ein `JOIN` bindet eine Socket-Verbindung an genau einen Kanal.

## Tool-Regeln

- Behandle `tmi.simpleyth` als Bot/System-Absender und zähle ihn nicht als Zuschauer.
- Sende keinen API-Key an beliebige Drittserver; nur an den von SimpleYTH bereitgestellten `wss://`-Endpunkt.
- Speichere den Key möglichst nur für die laufende Konfiguration. Beim Teilen einer OBS-Collection oder eines Tool-Setups darf der Key nicht mit exportiert werden.
- Reconnects dürfen denselben Key verwenden. Mehrere parallele kw.media-Tools eines Streamers sind erlaubt.

## Lokaler Testclient auf defender833

Nach dem Deployment kann der kleine Client `website/scripts/kwmedia-irc-test-client.js` direkt auf dem Server laufen. Er schreibt den API-Key nicht in eine Datei, nicht in die Shell-History und nicht in seine Ausgabe. Der API-Key muss in der SimpleYTH-Dashboard-Seite `/Api` erzeugt und beim Erstellen sicher gespeichert werden; bestehende Key-Werte sind absichtlich nicht aus der Datenbank wiederherstellbar.

```bash
ssh defender833
cd /root/SimpleYTHelper
read -rsp "SimpleYTH API-Key: " SYTH_KWM_TEST_API_KEY; echo
export SYTH_KWM_TEST_API_KEY
# Standard: wss://syth.games-on-sale.de/kwmedia und Kanal Defender833
node website/scripts/kwmedia-irc-test-client.js

# Optional einen anderen eigenen Kanal oder Test-Endpunkt wählen:
# SYTH_KWM_CHANNEL="<kanalname-oder-channel-id>" SYTH_KWM_WS_URL="wss://<adresse>/kwmedia" node website/scripts/kwmedia-irc-test-client.js
```

Der Client erwartet innerhalb von zwei Minuten `ROOMSTATE`, beantwortet `PING` mit `PONG` und gibt danach neue IRC-Chatzeilen aus. Beenden mit `Ctrl+C`.

## Debug-Checkliste

1. Ist die WebSocket-URL `wss://` und exakt die von SimpleYTH bereitgestellte Adresse?
2. Wird `PASS` vor `JOIN` gesendet?
3. Enthält die tatsächlich gesendete Zeile einen Key, der im selben SimpleYTH-Account sichtbar ist?
4. Stimmt der `JOIN`-Kanal mit einem eigenen gespeicherten YouTube-/Twitch-Kanal überein?
5. Kommt `ROOMSTATE`? Falls nicht: `NOTICE` wörtlich anzeigen und Key/Join prüfen.
6. Erscheint `ROOMSTATE`, aber keine Nachricht: prüfen, ob auf dem ausgewählten Kanal gerade wirklich neuer YouTube- oder Twitch-Chat eingeht. Alte Historie wird absichtlich nicht nachgeliefert.
