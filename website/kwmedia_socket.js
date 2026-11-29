const crypto = require("crypto");
const WebSocket = require("ws");
const ApiKey = require("../models/syth_api_key.js");
const Login = require("../models/syth_login.js");
const Token = require("../models/syth_token.js");
const Channel = require("../models/channel.js");
const LiveChatEvent = require("../models/live_chat_event.js");
const KwmediaSocketLog = require("../models/syth_kwmedia_socket_log.js");

const POLL_INTERVAL_MS = 1000;
const PING_INTERVAL_MS = 60000;
const MAX_LINE_LENGTH = 8192;

function keyHash(value) {
  return crypto
    .createHash("sha256")
    .update(value)
    .digest("hex");
}

async function ownedChannels(userId) {
  const tokenRows = await Token.query()
    .where("user_id", userId)
    .select("service_user");
  const ids = tokenRows.map(row => row.service_user).filter(Boolean);
  if (!ids.length) return [];
  return Channel.query()
    .whereIn("channel_id", ids)
    .select("service", "channel_id", "channel_title");
}

async function authenticate(presentedKey) {
  if (!presentedKey) return null;
  const apiKey = await ApiKey.query().findOne({
    key_hash: keyHash(presentedKey)
  });
  if (!apiKey || apiKey.revoked_at) return null;
  const owner = await Login.query().findById(apiKey.owner_id);
  if (!owner) return null;
  return {
    apiKeyId: apiKey.id,
    ownerId: owner.id,
    channels: await ownedChannels(owner.id)
  };
}

function ircTag(value) {
  return String(value || "")
    .replace(/\\/g, "\\\\")
    .replace(/ /g, "\\s")
    .replace(/;/g, "\\:")
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n");
}

function ircText(value) {
  return String(value || "").replace(/[\r\n]/g, " ");
}

function ircLogin(event) {
  const handle = String(event.author_handle || "")
    .replace(/^@/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "");
  if (handle) return handle;
  const stable = String(event.author_id || "viewer")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
  return (stable || "viewer").slice(0, 24);
}

function normalized(value) {
  return String(value || "")
    .replace(/^#/, "")
    .trim()
    .toLowerCase();
}

function channelForJoin(channels, requested) {
  if (channels.length === 1) return channels[0];
  const wanted = normalized(requested);
  return channels.find(channel =>
    [channel.channel_id, channel.channel_title].some(
      value => normalized(value) === wanted
    )
  );
}

function send(ws, line) {
  if (ws.readyState === WebSocket.OPEN) ws.send(line + "\r\n");
}

function remoteAddress(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "")
    .split(",")[0]
    .trim();
  return forwarded || req.socket.remoteAddress || "unknown";
}

function notice(ws, text) {
  send(ws, ":tmi.simpleyth NOTICE * :" + ircText(text));
}

function messageLine(event, channelName) {
  const login = ircLogin(event);
  const badges = [];
  if (event.author_is_owner) badges.push("broadcaster/1");
  if (event.author_is_moderator) badges.push("moderator/1");
  if (event.author_is_member) badges.push("subscriber/1");
  const tags = [
    "badges=" + badges.join(","),
    "display-name=" + ircTag(event.author_display_name || login),
    "id=" + ircTag(event.source_event_id || event.id),
    "user-id=" + ircTag(event.author_id || login)
  ];
  return (
    "@" +
    tags.join(";") +
    " :" +
    login +
    "!" +
    login +
    "@" +
    ircTag(event.service || "simpleyth") +
    " PRIVMSG #" +
    channelName +
    " :" +
    ircText(event.text)
  );
}

function isForwardableMessage(event) {
  // REST returns camelCase while the gRPC stream uses uppercase enum names.
  // Normalize both representations before selecting IRC-visible chat events.
  return [
    "textmessageevent",
    "superchatevent",
    "membermilestonechatevent"
  ].includes(
    String(event.type || "")
      .replace(/_/g, "")
      .toLowerCase()
  );
}

async function latestCursor(channelId) {
  const row = await LiveChatEvent.query()
    .where("channel_id", channelId)
    .max("id as id")
    .first();
  return row && row.id ? Number(row.id) : 0;
}

function attachKwmMediaSocket(server, options) {
  const path = (options && options.path) || "/kwmedia";
  const wss = new WebSocket.Server({ noServer: true, clientTracking: false });

  server.on("upgrade", function(req, socket, head) {
    const requestPath = new URL(req.url, "http://localhost").pathname;
    if (requestPath !== path) return;
    wss.handleUpgrade(req, socket, head, function(ws) {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", function(ws, req) {
    const connectedAt = new Date();
    const connectionId = crypto.randomBytes(24).toString("hex");
    const state = {
      auth: null,
      channel: null,
      cursor: 0,
      buffer: "",
      logIds: [],
      remoteAddress: remoteAddress(req)
    };

    const poll = async function() {
      if (!state.channel || ws.readyState !== WebSocket.OPEN) return;
      try {
        const events = await LiveChatEvent.query()
          .where("channel_id", state.channel.channel_id)
          .where("id", ">", state.cursor)
          .orderBy("id", "asc")
          .limit(200);
        for (const event of events) {
          state.cursor = Number(event.id);
          if (isForwardableMessage(event))
            send(
              ws,
              messageLine(
                event,
                normalized(state.channel.channel_title) ||
                  state.channel.channel_id
              )
            );
        }
      } catch (error) {
        notice(ws, "Chat unavailable: internal error");
      }
    };

    const handleLine = async function(line) {
      if (!line || line.length > MAX_LINE_LENGTH)
        return ws.close(1009, "line too long");
      const pass = /^PASS\s+(.+)$/i.exec(line);
      if (pass) {
        state.auth = authenticate(pass[1].trim());
        return;
      }
      if (
        /^NICK\s+/i.test(line) ||
        /^CAP REQ\s+/i.test(line) ||
        /^PONG\s+/i.test(line)
      )
        return;
      const join = /^JOIN\s+#?([^\s]+)$/i.exec(line);
      if (!join) return;
      const auth = state.auth && (await state.auth);
      if (!auth) return notice(ws, "Login authentication failed");
      const channel = channelForJoin(auth.channels, join[1]);
      if (!channel) return notice(ws, "Chat unavailable: invalid channel");
      state.channel = channel;
      state.cursor = await latestCursor(channel.channel_id);
      const log = await KwmediaSocketLog.query().insert({
        connection_id: connectionId,
        api_key_id: auth.apiKeyId,
        owner_id: auth.ownerId,
        remote_address: state.remoteAddress,
        channel_id: channel.channel_id,
        channel_title: channel.channel_title || null,
        connected_at: connectedAt,
        joined_at: new Date()
      });
      state.logIds.push(log.id);
      send(
        ws,
        ":tmi.simpleyth ROOMSTATE #" +
          (normalized(channel.channel_title) || channel.channel_id)
      );
    };

    ws.on("message", function(data) {
      state.buffer += data.toString("utf8");
      const lines = state.buffer.split(/\r?\n/);
      state.buffer = lines.pop();
      lines
        .reduce(function(chain, line) {
          return chain.then(function() {
            return handleLine(line);
          });
        }, Promise.resolve())
        .catch(function() {
          notice(ws, "Chat unavailable: internal error");
        });
    });

    const polling = setInterval(poll, POLL_INTERVAL_MS);
    const keepalive = setInterval(function() {
      send(ws, "PING :tmi.simpleyth");
    }, PING_INTERVAL_MS);
    ws.on("close", function() {
      clearInterval(polling);
      clearInterval(keepalive);
      if (state.logIds.length) {
        KwmediaSocketLog.query()
          .whereIn("id", state.logIds)
          .whereNull("disconnected_at")
          .patch({ disconnected_at: new Date() })
          .catch(function(error) {
            console.error("kw.media socket audit close failed:", error.message);
          });
      }
    });
  });

  return wss;
}

module.exports = { attachKwmMediaSocket };
