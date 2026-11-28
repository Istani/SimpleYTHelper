#!/usr/bin/env node

const WebSocket = require("ws");

const url = process.env.SYTH_KWM_WS_URL;
const apiKey = process.env.SYTH_KWM_TEST_API_KEY;
const channel = process.env.SYTH_KWM_CHANNEL;
const timeoutMs = Number(process.env.SYTH_KWM_TEST_TIMEOUT_MS || 120000);

if (!url || !apiKey || !channel) {
  console.error(
    "Required: SYTH_KWM_WS_URL, SYTH_KWM_TEST_API_KEY and SYTH_KWM_CHANNEL"
  );
  process.exit(2);
}

if (!/^wss?:\/\//i.test(url)) {
  console.error("SYTH_KWM_WS_URL must start with ws:// or wss://");
  process.exit(2);
}

const socket = new WebSocket(url);
let roomStateReceived = false;

function send(line) {
  socket.send(line + "\r\n");
}

const timeout = setTimeout(function() {
  console.error("Timed out without a ROOMSTATE response.");
  socket.close();
  process.exitCode = 1;
}, timeoutMs);

socket.on("open", function() {
  console.log("connected");
  send("CAP REQ :twitch.tv/tags twitch.tv/commands");
  send("PASS " + apiKey);
  send("NICK simpleyth_kwmedia_test");
  send("JOIN #" + channel.replace(/^#/, ""));
});

socket.on("message", function(data) {
  const lines = data.toString("utf8").split(/\r?\n/).filter(Boolean);
  lines.forEach(function(line) {
    if (/^PING\s+/i.test(line)) send(line.replace(/^PING/i, "PONG"));
    if (/ ROOMSTATE /i.test(line)) {
      roomStateReceived = true;
      clearTimeout(timeout);
      console.log("ROOMSTATE received — waiting for new chat messages (Ctrl+C to stop).");
    }
    if (/ NOTICE /i.test(line)) console.error("NOTICE: " + line);
    else console.log("< " + line);
  });
});

socket.on("close", function(code, reason) {
  clearTimeout(timeout);
  console.log("closed", code, reason.toString("utf8"));
  if (!roomStateReceived) process.exitCode = 1;
});

socket.on("error", function(error) {
  clearTimeout(timeout);
  console.error("websocket error:", error.message);
  process.exitCode = 1;
});
