# kw.media Stream-Tools: IRC-WebSocket-Hand-off für Claude

> **Interne Integrationsbeschreibung für kw.media.** Dieses Dokument ist die vollständige technische Vorgabe für die kw.media-Anwendung. Es beschreibt einen Partneranschluss und ist **kein öffentlicher SimpleYTH-API-Vertrag**. Die separate REST-API bleibt in `docs/live-chat-api.md` dokumentiert.

## Auftrag für die kw.media-Anwendung

Implementiere den nachfolgenden Anschluss als **empfangenden Livechat-Adapter**. Die Anwendung verbindet sich selbstständig, verarbeitet neue Chatnachrichten und zeigt beziehungsweise nutzt sie sofort für die vorhandenen Stream-Tools.

- Verwende den Raw-WebSocket direkt; **nicht** Socket.IO.
- Verwende keine YouTube-, Twitch- oder zusätzliche kw.media-API für diesen Chatweg.
- Frage nicht nach einer alternativen URL, einem zusätzlichen Chat-Key, einer Video-ID oder einem Testserver. Die Produktionswerte stehen unten fest.
- Der Adapter ist nur zum Empfangen vorgesehen. Chatnachrichten werden nicht über diesen Socket gesendet.
- Alte Nachrichten dürfen nach einem Neuverbinden niemals als neue Tool-Ereignisse verarbeitet werden.

## Feste Produktionsdaten

| Wert | Produktionswert |
| --- | --- |
| WebSocket-URL | `wss://syth.games-on-sale.de/kwmedia` |
| Öffentliche IPv4-Adresse (nur Diagnose/DNS) | `2.59.133.105` |
| WebSocket-Pfad | `/kwmedia` |
| Protokoll | Raw WebSocket mit IRC-artigen Textzeilen |
| Authentifizierung | bestehender SimpleYTH-API-Key in `PASS` |
| Beispielkanal | `Defender833` |
| Beispiel-YouTube-Channel-ID | `UC5DOhI70dI3PnLPMkUsosgw` |

**Immer die Domain verwenden**, nicht die IP-Adresse: TLS ist für `syth.games-on-sale.de` ausgestellt. Die IP ist nur für Netzwerkdiagnosen dokumentiert und darf nicht als `wss://`-Hostname in die Anwendung übernommen werden.

## Zugang und Sicherheit

- Verwende den bestehenden SimpleYTH-API-Key des Streamer-Accounts. Es gibt keinen separaten kw.media-Login.
- Sende den Key nach dem WebSocket-Connect ausschließlich als `PASS <API-KEY>`.
- Ein Key ist an seinen SimpleYTH-Account gebunden. Ein Tool kann nur Kanäle dieses Accounts abonnieren.
- Der Key darf **nie** in URLs, Query-Parametern, Browser-Konsole, Telemetrie, Screenshots, Fehlermeldungen, Exporten oder Git gespeichert werden.
- Lies den Key aus der vorhandenen geschützten kw.media-Konfiguration. Bei einer Eingabemaske muss sie als Passwortfeld umgesetzt sein.
- Ein unbekannter oder widerrufener Key wird abgelehnt. Die Anwendung muss dann einen klaren Konfigurationsfehler zeigen und darf keine automatischen Schlüsselvarianten ausprobieren.

## Kanalwahl

`JOIN` wählt genau einen eigenen Kanal für diese Socket-Verbindung aus.

- Für den produktiven Defender833-Stream ist immer `JOIN #Defender833` zu verwenden.
- Bei mehreren verbundenen Kanälen muss der konfigurierte Wert entweder exakt dem gespeicherten Kanalnamen oder der gespeicherten Channel-ID entsprechen. Groß-/Kleinschreibung und ein führendes `#` sind unerheblich.
- Pro Tool-Instanz genau **eine** WebSocket-Verbindung pro ausgewähltem Kanal halten. Werden mehrere Kanäle benötigt, pro Kanal eine eigene Verbindung anlegen.
- Keine Video-ID oder `liveChatId` konfigurieren: SimpleYTH löst den aktuell laufenden Chat selbst auf.

## Verbindungsprotokoll

### Reihenfolge beim Connect

Nach `open` die folgenden Zeilen als UTF-8 senden; jede Zeile endet zwingend mit `\r\n`:

```text
CAP REQ :twitch.tv/tags twitch.tv/commands
PASS <SIMPLEYTH_API_KEY>
NICK justinfan_kwmedia
JOIN #Defender833
```

`CAP REQ` und `NICK` sind zur Twitch-IRC-Kompatibilität erlaubt; ihre konkreten Werte werden von SimpleYTH nicht ausgewertet. Entscheidend ist die Reihenfolge `PASS` vor `JOIN`.

### Sofort verwendbares Browser-JavaScript

Die Anwendung kann den folgenden Adapter direkt als Grundlage verwenden. `getSimpleYthApiKey()` muss den vorhandenen geschützten Konfigurationswert zurückgeben; der Key darf nicht geloggt werden.

```js
const SYTH_KWM_URL = "wss://syth.games-on-sale.de/kwmedia";
const SYTH_CHANNEL = "Defender833";

function connectSimpleYthChat(getSimpleYthApiKey, onMessage, onState) {
  let socket;
  let retryTimer;
  let retryMs = 1000;
  let stopped = false;

  function scheduleReconnect(reason) {
    if (stopped) return;
    onState?.({ connected: false, joined: false, reason });
    clearTimeout(retryTimer);
    retryTimer = setTimeout(open, retryMs);
    retryMs = Math.min(retryMs * 2, 30000);
  }

  function send(line) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(line + "\r\n");
  }

  function open() {
    const apiKey = getSimpleYthApiKey();
    if (!apiKey) {
      onState?.({ connected: false, joined: false, reason: "SimpleYTH API-Key fehlt" });
      return;
    }

    socket = new WebSocket(SYTH_KWM_URL);
    socket.addEventListener("open", () => {
      // Den API-Key nicht loggen oder in Statusobjekte übernehmen.
      send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      send("PASS " + apiKey);
      send("NICK justinfan_kwmedia");
      send("JOIN #" + SYTH_CHANNEL);
    });

    socket.addEventListener("message", event => {
      for (const line of String(event.data).split(/\r?\n/).filter(Boolean)) {
        if (line.startsWith("PING ")) {
          send("PONG" + line.slice(4));
          continue;
        }
        if (line.startsWith(":tmi.simpleyth ROOMSTATE ")) {
          retryMs = 1000;
          onState?.({ connected: true, joined: true, channel: SYTH_CHANNEL });
          continue;
        }
        if (line.startsWith(":tmi.simpleyth NOTICE ")) {
          onState?.({ connected: true, joined: false, reason: line });
          continue;
        }
        const parsed = parseSimpleYthPrivmsg(line);
        if (parsed) onMessage(parsed);
      }
    });
    socket.addEventListener("error", () => {}); // close steuert den Reconnect
    socket.addEventListener("close", () => scheduleReconnect("WebSocket getrennt"));
  }

  open();
  return () => {
    stopped = true;
    clearTimeout(retryTimer);
    socket?.close();
  };
}

function parseSimpleYthPrivmsg(line) {
  const match = /^@([^ ]*) :([^! ]+)!([^@ ]+)@([^ ]+) PRIVMSG #([^ ]+) :(.*)$/.exec(line);
  if (!match) return null;
  const tags = Object.fromEntries(match[1].split(";").map(part => {
    const index = part.indexOf("=");
    return [index < 0 ? part : part.slice(0, index), index < 0 ? "" : part.slice(index + 1)];
  }));
  const unescapeTag = value => String(value || "")
    .replace(/\\s/g, " ").replace(/\\:/g, ";")
    .replace(/\\r/g, "\r").replace(/\\n/g, "\n").replace(/\\\\/g, "\\");
  return {
    id: unescapeTag(tags.id),
    userId: unescapeTag(tags["user-id"]),
    displayName: unescapeTag(tags["display-name"]),
    badges: (tags.badges || "").split(",").filter(Boolean),
    login: match[2],
    source: match[4], // "youtube" oder "twitch"
    channel: match[5],
    text: match[6]
  };
}
```

Die Anwendung darf erst nach `ROOMSTATE` den Status „Chat verbunden“ anzeigen. Vorher ist der Socket zwar möglicherweise offen, aber noch keinem berechtigten Kanal zugeordnet.

## Nachrichten von SimpleYTH

### Erfolgreicher Join

```text
:tmi.simpleyth ROOMSTATE #defender833
```

Beim Join wird bewusst **keine Historie** geschickt. Das verhindert, dass frühere Votes, Commands, Bingo-Einträge oder Chataktionen beim Toolstart erneut ausgelöst werden.

### Livechat-Nachricht

Neue Chatnachrichten kommen als IRC-`PRIVMSG`:

```text
@badges=moderator/1,subscriber/1;display-name=Beispiel\sName;id=LCC.bbb222;user-id=UCbbbbbbbbbbbbbbbbbbbbbb :beispielname!beispielname@youtube PRIVMSG #defender833 :!tod
```

| Element | Verwendung in kw.media |
| --- | --- |
| `id` | Provider-Nachrichten-ID; zur Deduplizierung verwenden |
| `user-id` | stabile Provider-User-ID, bei YouTube typischerweise `UC…` |
| `display-name` | Anzeigename; IRC-escaped, `\s` bedeutet Leerzeichen |
| Prefix-Login | normalisierter Handle; bei fehlendem Handle stabiler Fallback aus der User-ID |
| `badges` | bekannte Rollen: `broadcaster/1`, `moderator/1`, `subscriber/1` |
| Host im Prefix | Quellplattform: `youtube` oder `twitch` |
| Text nach ` :` | unveränderter Chattext für die Tool-Logik |

Unbekannte Tags ignorieren. Fehlende Rollen oder Handles nicht erraten. `tmi.simpleyth` ist ein Systemabsender und keine Chatperson.

### Verifiziertes Live-Beispiel: Defender833

Während der produktiven YouTube-Übertragung von `Defender833` wurde die Nachricht `test 2` erfolgreich importiert, im Event-Puffer gespeichert und anschließend über diesen Anschluss an die CLI ausgegeben.

```text
Typ:        TEXT_MESSAGE_EVENT
Quelle:     youtube
Kanal:      Defender833 (UC5DOhI70dI3PnLPMkUsosgw)
Chattext:   test 2
```

Der gRPC-Importer liefert Event-Typen in Großschreibung mit Unterstrichen. Die Produktion normalisiert diese bereits vor dem IRC-Fan-out. kw.media muss daher **nur** die IRC-Zeilen verarbeiten und darf sich nicht auf interne Event-Typnamen stützen.

### Fehlerantworten

```text
:tmi.simpleyth NOTICE * :Login authentication failed
:tmi.simpleyth NOTICE * :Chat unavailable: invalid channel
:tmi.simpleyth NOTICE * :Chat unavailable: internal error
```

- Bei `Login authentication failed`: gespeicherten API-Key prüfen oder neu im SimpleYTH-Dashboard unter `/Api` erzeugen. Nicht wiederholt mit Varianten desselben Keys versuchen.
- Bei `invalid channel`: Kanalname bzw. Channel-ID prüfen; der Kanal muss dem API-Key-Account gehören.
- Bei `internal error`: Verbindung mit Backoff neu aufbauen und die nicht sensitive Fehlermeldung anzeigen.
- Nach einer `NOTICE` bleibt der Socket offen. Ein neuer `JOIN` ist möglich; im Fehlerfall ist jedoch ein kontrollierter Reconnect mit Backoff robuster.

### Keepalive

SimpleYTH sendet regelmäßig:

```text
PING :tmi.simpleyth
```

Sofort antworten:

```text
PONG :tmi.simpleyth
```

## Reconnect, Deduplizierung und Tool-Verhalten

1. Bei `close` oder Netzfehler nach 1 s, 2 s, 4 s, 8 s, … maximal 30 s erneut verbinden.
2. Nach jedem Reconnect immer neu `PASS`, `NICK` und `JOIN` senden und erneut auf `ROOMSTATE` warten.
3. Eine Socket-Verbindung liefert nur Ereignisse, die **nach** ihrem erfolgreichen Join entstehen. Daraus folgt: Reconnects erzeugen keine absichtliche Historienwiedergabe.
4. Trotzdem die `id` einer empfangenen `PRIVMSG` kurzzeitig deduplizieren, damit ein UI- oder eigener Reconnect-Race keine doppelte Toolaktion erzeugt.
5. Bei einer Trennung den Toolstatus sichtbar auf „Chat wird neu verbunden“ setzen; Toolaktionen erst nach erneutem `ROOMSTATE` wieder freigeben.
6. Keine Nachricht selbst über diesen Socket an YouTube/Twitch senden. Dafür existiert in diesem Vertrag kein Command.

## Plattformgrenzen für Release 1

- **YouTube:** Textnachrichten sowie Text enthaltende Super Chats und Milestone-Chats werden als `PRIVMSG` geliefert.
- **Twitch:** Textnachrichten werden geliefert. Rollen und Handles werden nur verwendet, wenn sie vom bestehenden Twitch-Ingest zuverlässig gespeichert sind.
- **Discord:** ist nicht Teil dieses Tool-Anschlusses.
- Einzelne YouTube-Löschungen können nicht zuverlässig in Echtzeit erkannt werden. Nicht auf `CLEARMSG` bauen.
- YouTube-Bans/Timeouts werden nicht verlässlich als `CLEARCHAT` geliefert.
- Es gibt keine historische Nachlieferung, keine Schreibfunktion und keine garantierte Lösch-/Moderationsereignis-Semantik.

## Debug-Checkliste für kw.media

1. Ist die URL exakt `wss://syth.games-on-sale.de/kwmedia`? Nicht die IP verwenden.
2. Wird `PASS` mit dem bestehenden Key vor `JOIN #Defender833` gesendet?
3. Kommt `ROOMSTATE #defender833`? Erst dann ist der Anschluss aktiv.
4. Wird jedes Server-`PING` mit passendem `PONG` beantwortet?
5. Ist auf `Defender833` aktuell wirklich ein neuer YouTube- oder Twitch-Chat aktiv? Historie wird absichtlich nicht geliefert.
6. Bei fehlendem `PRIVMSG`: zuerst die nicht sensitive `NOTICE`/Close-Ursache und den Join-Status prüfen; API-Key niemals in Debugausgaben aufnehmen.
7. Bei einem neuen Kanal: nur den konfigurierten `JOIN`-Wert auf dessen gespeicherten Kanalnamen oder Channel-ID ändern. URL und Protokoll bleiben identisch.
