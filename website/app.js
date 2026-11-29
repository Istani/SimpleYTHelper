process.chdir(__dirname);
const package_info = require("./package.json");
var software = package_info.name + " (V " + package_info.version + ")";
console.log(software);
console.log("===");
console.log();
const config = require("dotenv").config({ path: "../.env" });
const PORT = 3000;

/* Node Functions */
const async = require("async");

const Login = require("./models/syth_login.js");
const Token = require("./models/syth_token.js");
const User_Channel = require("./models/channel.js");
const ChatCommandEndpoint = require("./models/chat_command_endpoint.js");
const ChatCommand = require("./models/chat_command.js");
const SythDiscordGuild = require("./models/syth_discord_guild.js");
const Chat = require("./models/chat_message.js");
const Video = require("./models/videos.js");
const Member = require("./models/member.js");
const RpgChar = require("./models/rpg_char.js");
const RpgInventory = require("./models/rpg_inventory.js");
const RpgLog = require("./models/rpg_log.js");
const Playlist = require("./models/playlists.js");
const PlaylistItem = require("./models/playlists_items.js");
const ApiKey = require("./models/syth_api_key.js");
const ApiUsage = require("./models/syth_api_usage.js");
const KwmediaSocketLog = require("../models/syth_kwmedia_socket_log.js");
const ChannelAnalyticsHistory = require("./models/channel_analytics_history.js");
const VideoAnalyticsHistory = require("./models/video_analytics_history.js");
const {
  createApiRouter,
  createCsrfToken,
  isApiAdmin,
  keyHash,
  requireCsrf,
  requireSessionUser,
  sessionUser
} = require("./api.js");
const crypto = require("crypto");
const emoji = require("node-emoji");
const session_secret = new Buffer(package_info.name).toString("base64");

/* Webserver */
var express = require("express");
var exphbs = require("express-handlebars");
var bodyParser = require("body-parser");
var cookieParser = require("cookie-parser");
var session = require("express-session");
var i18n = require("i18n");
var passport = require("passport");
var youtube_auth = require("./oauth/youtube.js");
var twitch_auth = require("./oauth/twitch.js");
var discord_auth = require("./oauth/discord.js");
const { revokeOAuthToken } = require("./oauth-revoke.js");

var hbs = exphbs.create({
  helpers: {
    emojify: function(value) {
      return emoji.emojify(String(value == null ? "" : value));
    },
    platformClass: function(value) {
      var service = String(value == null ? "" : value).toLowerCase();
      return ["youtube", "twitch", "discord"].indexOf(service) !== -1
        ? service
        : "unknown";
    },
    platformLabel: function(value) {
      var service = String(value == null ? "" : value).toLowerCase();
      return (
        { youtube: "YouTube", twitch: "Twitch", discord: "Discord" }[service] ||
        String(value == null ? "Unbekannt" : value)
      );
    },
    formatNumber: function(value) {
      if (value === null || value === undefined || value === "") return "—";
      var numeric =
        typeof value === "number"
          ? value
          : Number(
              String(value)
                .replace(/\s/g, "")
                .replace(",", ".")
            );
      if (!Number.isFinite(numeric)) return String(value);
      return new Intl.NumberFormat("de-DE", {
        maximumFractionDigits: 2
      }).format(numeric);
    },
    formatDateTime: function(value) {
      if (value === null || value === undefined || value === "") return "—";
      var text = String(value).trim();
      var date = /^\d{4}-\d{2}-\d{2}$/.test(text)
        ? new Date(text + "T00:00:00")
        : new Date(text);
      if (Number.isNaN(date.getTime())) return text;
      return new Intl.DateTimeFormat("de-DE", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23"
      })
        .format(date)
        .replace(",", "");
    },
    formatDateRange: function(start, end, timestamp) {
      if ((!start || !end) && timestamp) {
        var snapshot = new Date(timestamp);
        if (!Number.isNaN(snapshot.getTime())) {
          var legacyEnd = new Date(snapshot);
          legacyEnd.setDate(legacyEnd.getDate() - 14);
          var legacyStart = new Date(legacyEnd);
          legacyStart.setDate(legacyStart.getDate() - 90);
          start = legacyStart;
          end = legacyEnd;
        }
      }
      if (!start || !end) return "Zeitraum nicht verfügbar";
      var format = function(value) {
        var date =
          value instanceof Date
            ? value
            : new Date(String(value).slice(0, 10) + "T00:00:00");
        if (Number.isNaN(date.getTime())) return "—";
        return new Intl.DateTimeFormat("de-DE", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric"
        }).format(date);
      };
      return format(start) + " – " + format(end);
    },
    i18n: function(key, options) {
      var temp_data = {};
      temp_data.data = options;
      var translate =
        options &&
        options.data &&
        options.data.root &&
        options.data.root.i18nTranslate;
      var result = (translate || i18n.__)(key, options);
      result = result.split("[[").join("{{");
      result = result.split("]]").join("}}");
      //result = hbs.handlebars.escapeExpression(result);
      result = hbs.handlebars.compile(result); // Dann ist der String leer!
      result = result(temp_data);
      return result;
    }
  },
  partialsDir: __dirname + "/views/partials",
  defaultLayout: "main",
  extname: ".hbs"
});

var app = express();
var server = require("http").createServer(app);
var io = require("socket.io")(server, {
  cors: {
    origin: "*"
  }
});
require("./kwmedia_socket.js").attachKwmMediaSocket(server);

io.on("connection", function(socket) {
  //console.log("Connection");
  socket.emit("debug", { text: "connection" });
  socket.on("message", function(func, data) {
    console.log(func, ":", data);
  });
  socket.on("disconnect", function() {});
});

app.engine(".hbs", hbs.engine);
app.set("view engine", ".hbs");
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(passport.initialize());
app.use(cookieParser());
app.use(
  session({
    key: "login_check",
    secret: session_secret,
    resave: true,
    saveUninitialized: false,
    cookie: {
      maxAge: 600000,
      httpOnly: true,
      sameSite: "lax"
    }
  })
);
app.use(express.static("public"));
app.use(function(req, res, next) {
  req.app.locals.layout = "main";
  const startedAt = Date.now();
  req.requestId = crypto.randomBytes(8).toString("hex");
  res.set("X-Request-Id", req.requestId);
  res.on("finish", function() {
    console.log(
      JSON.stringify({
        event: "http_request",
        request_id: req.requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        duration_ms: Date.now() - startedAt
      })
    );
  });
  //console.log(req.session);
  req.custom_data = {};
  if (req.session) {
    req.custom_data.session = {};
    req.custom_data.session.user = req.session.user;
  }
  next();
});

i18n.configure({
  defaultLocale: "de",
  cookie: "syth_language",
  directory: "./locales",
  queryParameter: "lang",
  extension: ".json"
});
app.use(i18n.init);
app.use(function(req, res, next) {
  res.locals.i18nTranslate = res.__;
  next();
});

youtube_auth(passport);
twitch_auth(passport);
discord_auth(passport);
app.get(
  "/auth/youtube",
  passport.authenticate("youtube", {
    scope: ["https://www.googleapis.com/auth/youtube"]
  })
);
app.get(
  "/auth/youtube/callback",
  passport.authenticate("youtube", { session: false }),
  async function(req, res) {
    var temp_data = {};
    //console.log(req.user.profile);
    if (req.session.user) {
      temp_data.service = "youtube";
      temp_data.user_id = req.session.user[0].id;
      temp_data.access_token = req.user.accessToken;
      temp_data.refresh_token = req.user.refreshToken;
      temp_data.service_user = req.user.profile.id;

      await Token.query().insert(temp_data);

      res.redirect("/Dashboard");
    } else {
      temp_data.error = {};
      temp_data.error.code = "Error";
      temp_data.error.text = i18n.__("Can't find Session User!");
      res.render("error", { data: temp_data });
    }
  }
);

app.get(
  "/auth/twitch",
  passport.authenticate("twitch", {
    scope: [
      "analytics:read:games channel:read:subscriptions moderator:read:followers user:read:broadcast"
    ]
  })
);
app.get(
  "/auth/twitch/callback",
  passport.authenticate("twitch", { session: false }),
  async function(req, res) {
    var temp_data = {};
    //console.log(req.user.profile);
    if (req.session.user) {
      temp_data.service = "twitch";
      temp_data.user_id = req.session.user[0].id;
      temp_data.access_token = req.user.accessToken;
      temp_data.refresh_token = req.user.refreshToken;
      temp_data.service_user = req.user.profile.id;

      await Token.query().insert(temp_data);

      res.redirect("/Dashboard");
    } else {
      temp_data.error = {};
      temp_data.error.code = "Error";
      temp_data.error.text = i18n.__("Can't find Session User!");
      res.render("error", { data: temp_data });
    }
  }
);
app.get(
  "/auth/discord",
  passport.authenticate("discord", { scope: "identify" })
);
app.get(
  "/auth/discord/callback",
  passport.authenticate("discord", { session: false }),
  async function(req, res) {
    var temp_data = {};
    //console.log(req.user.profile);
    if (req.session.user) {
      temp_data.service = "discord";
      temp_data.user_id = req.session.user[0].id;
      temp_data.access_token = req.user.accessToken;
      temp_data.refresh_token = req.user.refreshToken;
      temp_data.service_user = req.user.profile.id;

      await Token.query().insert(temp_data);

      res.redirect("/Dashboard");
    } else {
      temp_data.error = {};
      temp_data.error.code = "Error";
      temp_data.error.text = i18n.__("Can't find Session User!");
      res.render("error", { data: temp_data });
    }
  }
);

app.get("/Logout", function(req, res) {
  req.session.destroy(function(err) {
    res.redirect("/Login");
  });
});

app.get("/Login", function(req, res) {
  var temp_data = {};
  res.render("login", { data: temp_data });
});
app.post("/Login", async function(req, res) {
  var temp_data = {};
  temp_data.login = await Login.query()
    .where("user", req.body.email)
    .where("pass", req.body.password);
  if (temp_data.login.length == 0) {
    delete temp_data.login;
  }

  if (temp_data.login === undefined) {
    temp_data.error = {};
    temp_data.error.code = i18n.__("Wrong Login!");
    temp_data.error.text = i18n.__(
      "Wrong Login Information! Please Check your E-Mail and Password!"
    );
    res.render("login", { data: temp_data });
  } else {
    req.session.user = temp_data.login;
    res.redirect("/Dashboard");
  }
});

app.get("/Register", function(req, res) {
  var temp_data = {};
  res.render("register", { data: temp_data });
});
app.post("/Register", async function(req, res) {
  // ToDo: Daten auswerten
  var temp_data = {};
  var data = req.body;
  if (data.password != data.password_repeat || data.password == "") {
    var err = {};
    err.code = i18n.__("Password did not Match!");
    err.text = i18n.__("Please Check you Passwords!");
    temp_data.error = err;
  }
  if (data.email == "") {
    var err = {};
    err.code = i18n.__("Email Empty!");
    err.text = i18n.__("Please Check you E-Mail!");
    temp_data.error = err;
  }
  if (typeof data.AGB == "undefined") {
    var err = {};
    err.code = i18n.__("AGB!");
    err.text = i18n.__("Please Check our AGB!");
    temp_data.error = err;
  }

  var login = await Login.query().where("user", data.email);
  if (typeof temp_data.error == "undefined" && login.length > 0) {
    var err = {};
    err.code = i18n.__("In Use!");
    err.text = i18n.__("Your E-Mail Adress is already used!");
    temp_data.error = err;
  }
  if (typeof temp_data.error != "undefined") {
    //console.log(req.originalUrl, ": ", temp_data.error.code);
    res.render("register", { data: temp_data });
    return;
  }
  var new_login = {};
  new_login.user = data.email;
  new_login.pass = data.password;
  if (typeof data.newsletter != "undefined") {
    new_login.is_newsletter = true;
  }
  new_login.activation_code = "";
  var currentuser = await Login.query().insert(new_login);
  req.session.user = currentuser;
  res.redirect("/Dashboard");
});

app.use("/api/v1", createApiRouter());

app.get("/Api", requireSessionUser, async function(req, res, next) {
  try {
    var user = sessionUser(req);
    var temp_data = { login: user, csrf_token: createCsrfToken(req) };
    temp_data.keys = await ApiKey.query()
      .where("owner_id", user.id)
      .orderBy("created_at", "desc");
    temp_data.created_key = req.session.api_created_key;
    delete req.session.api_created_key;
    res.render("api", { data: temp_data });
  } catch (error) {
    next(error);
  }
});

app.post("/Api/Keys", requireSessionUser, requireCsrf, async function(
  req,
  res,
  next
) {
  try {
    var label = String(req.body.label || "").trim();
    if (!label || label.length > 100)
      return res.status(400).send(i18n.__("Invalid key label."));
    var secret =
      "syth_" +
      crypto
        .randomBytes(32)
        .toString("base64")
        .replace(/[^a-zA-Z0-9]/g, "");
    var user = sessionUser(req);
    await ApiKey.query().insert({
      owner_id: user.id,
      label: label,
      key_prefix: secret.slice(0, 16),
      key_hash: keyHash(secret)
    });
    req.session.api_created_key = secret;
    res.redirect("/Api");
  } catch (error) {
    next(error);
  }
});

app.post(
  "/Api/Keys/:id/Revoke",
  requireSessionUser,
  requireCsrf,
  async function(req, res, next) {
    try {
      var user = sessionUser(req);
      var keyId = Number(req.params.id);
      if (!Number.isSafeInteger(keyId) || keyId < 1)
        return res.status(400).send(i18n.__("Invalid API key."));
      await ApiKey.query()
        .where("id", keyId)
        .where("owner_id", user.id)
        .patch({ revoked_at: new Date() });
      res.redirect("/Api");
    } catch (error) {
      next(error);
    }
  }
);

app.get("/Api/Docs", requireSessionUser, function(req, res) {
  res.render("api_docs", { data: { login: sessionUser(req) } });
});

app.get("/Admin/Api", requireSessionUser, async function(req, res, next) {
  try {
    var user = sessionUser(req);
    if (!isApiAdmin(user))
      return res
        .status(403)
        .send(i18n.__("API administrator privileges required."));
    var temp_data = { login: user, csrf_token: createCsrfToken(req) };
    temp_data.users = await Login.query()
      .select("id", "user", "is_admin", "is_api_admin")
      .orderBy("id");
    var usageBase = ApiUsage.query();
    var usageSummary = await usageBase
      .clone()
      .select(
        ApiUsage.raw("COUNT(*) AS total_requests"),
        ApiUsage.raw(
          "COALESCE(SUM(created_at >= DATE_SUB(NOW(), INTERVAL 1 DAY)), 0) AS requests_last_24h"
        ),
        ApiUsage.raw(
          "COALESCE(SUM(created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)), 0) AS requests_last_30d"
        ),
        ApiUsage.raw("COALESCE(ROUND(AVG(duration_ms)), 0) AS avg_duration_ms")
      )
      .first();
    temp_data.usage = {
      total_requests: usageSummary.total_requests || 0,
      requests_last_24h: usageSummary.requests_last_24h || 0,
      requests_last_30d: usageSummary.requests_last_30d || 0,
      avg_duration_ms: usageSummary.avg_duration_ms || 0,
      by_endpoint: await usageBase
        .clone()
        .select(
          "endpoint",
          ApiUsage.raw("COUNT(*) AS requests"),
          ApiUsage.raw(
            "COALESCE(ROUND(AVG(duration_ms)), 0) AS avg_duration_ms"
          ),
          ApiUsage.raw("COALESCE(SUM(response_bytes), 0) AS response_bytes")
        )
        .groupBy("endpoint")
        .orderBy("requests", "desc")
        .limit(20),
      by_key: await usageBase
        .clone()
        .join("syth_api_key", "syth_api_usage.api_key_id", "syth_api_key.id")
        .join("syth_login", "syth_api_usage.owner_id", "syth_login.id")
        .select(
          "syth_login.user",
          "syth_api_key.key_prefix",
          ApiUsage.raw("COUNT(*) AS requests"),
          ApiUsage.raw("MAX(syth_api_usage.created_at) AS last_request_at")
        )
        .groupBy(
          "syth_api_usage.api_key_id",
          "syth_login.user",
          "syth_api_key.key_prefix"
        )
        .orderBy("requests", "desc")
        .limit(20)
    };
    res.render("admin_api", { data: temp_data });
  } catch (error) {
    next(error);
  }
});

app.get("/Admin/Api/Kwmedia-Sockets", requireSessionUser, async function(
  req,
  res,
  next
) {
  try {
    var user = sessionUser(req);
    if (!isApiAdmin(user))
      return res
        .status(403)
        .send(i18n.__("API administrator privileges required."));
    var socketLogs = await KwmediaSocketLog.query()
      .join("syth_login", "syth_kwmedia_socket_log.owner_id", "syth_login.id")
      .join(
        "syth_api_key",
        "syth_kwmedia_socket_log.api_key_id",
        "syth_api_key.id"
      )
      .select(
        "syth_kwmedia_socket_log.id",
        "syth_kwmedia_socket_log.remote_address",
        "syth_kwmedia_socket_log.channel_id",
        "syth_kwmedia_socket_log.channel_title",
        "syth_kwmedia_socket_log.connected_at",
        "syth_kwmedia_socket_log.joined_at",
        "syth_kwmedia_socket_log.disconnected_at",
        "syth_login.user",
        "syth_api_key.key_prefix"
      )
      .orderBy("syth_kwmedia_socket_log.joined_at", "desc")
      .limit(200);
    res.render("admin_kwmedia_sockets", {
      data: { login: user, socket_logs: socketLogs }
    });
  } catch (error) {
    next(error);
  }
});

app.post("/Admin/Api/:id", requireSessionUser, requireCsrf, async function(
  req,
  res,
  next
) {
  try {
    var actor = sessionUser(req);
    if (!isApiAdmin(actor))
      return res
        .status(403)
        .send(i18n.__("API administrator privileges required."));
    var targetId = Number(req.params.id);
    if (!Number.isSafeInteger(targetId) || targetId < 1)
      return res.status(400).send(i18n.__("Invalid user ID."));
    await Login.query()
      .findById(targetId)
      .patch({ is_api_admin: req.body.is_api_admin === "1" });
    res.redirect("/Admin/Api");
  } catch (error) {
    next(error);
  }
});

app.get("/Commands", requireSessionUser, async function(req, res, next) {
  try {
    const user = sessionUser(req);
    const endpoints = [];
    const channels = await User_Channel.query()
      .where("user_id", user.id)
      .whereIn("service", ["twitch", "youtube"]);
    for (const channel of channels)
      endpoints.push({
        service: channel.service,
        endpoint_id: channel.channel_id,
        name: channel.channel_title || channel.channel_id
      });
    const guilds = await SythDiscordGuild.query().where("owner_id", user.id);
    for (const guild of guilds)
      endpoints.push({
        service: "discord",
        endpoint_id: guild.guild_id,
        name: guild.guild_name || guild.guild_id
      });
    const settings = await ChatCommandEndpoint.query().where(
      "owner_id",
      user.id
    );
    const byKey = new Map(
      settings.map(row => [row.service + ":" + row.endpoint_id, row])
    );
    endpoints.forEach(endpoint => {
      const setting = byKey.get(endpoint.service + ":" + endpoint.endpoint_id);
      endpoint.prefix = setting ? setting.prefix : "!";
      endpoint.commands_enabled = setting ? !!setting.commands_enabled : true;
    });
    const userCommands = await ChatCommand.query()
      .where("owner_key", "user:" + user.id)
      .orderBy("name");
    const globalCommands = await ChatCommand.query()
      .where("owner_key", "global")
      .orderBy("name");
    res.render("commands", {
      data: {
        login: user,
        endpoints: endpoints,
        user_commands: userCommands,
        global_commands: globalCommands,
        csrf_token: createCsrfToken(req)
      }
    });
  } catch (error) {
    next(error);
  }
});

app.post("/Commands/Endpoints", requireSessionUser, requireCsrf, async function(
  req,
  res,
  next
) {
  try {
    const user = sessionUser(req);
    const service = String(req.body.service || "");
    const endpointId = String(req.body.endpoint_id || "");
    const prefix = String(req.body.prefix || "").trim();
    if (
      !["twitch", "youtube", "discord"].includes(service) ||
      !endpointId ||
      !prefix ||
      prefix.length > 10 ||
      /[\u0000-\u001f\s]/.test(prefix)
    )
      return res.status(400).send("Ungültige Command-Einstellung.");
    let allowed = false;
    if (service === "discord")
      allowed = !!(await SythDiscordGuild.query()
        .where("guild_id", endpointId)
        .where("owner_id", user.id)
        .first());
    else
      allowed = !!(await User_Channel.query()
        .where("user_id", user.id)
        .where("service", service)
        .where("channel_id", endpointId)
        .first());
    if (!allowed)
      return res
        .status(403)
        .send("Dieser Zugangspunkt gehört nicht zu deinem Konto.");
    const row = {
      service: service,
      endpoint_id: endpointId,
      owner_id: user.id,
      prefix: prefix,
      // The unchecked fallback and checked checkbox share the same field name.
      // Express parses the checked case as ["0", "1"], so accept either shape.
      commands_enabled: Array.isArray(req.body.commands_enabled)
        ? req.body.commands_enabled.includes("1")
        : req.body.commands_enabled === "1"
    };
    const existing = await ChatCommandEndpoint.query().findById([
      service,
      endpointId
    ]);
    if (existing)
      await ChatCommandEndpoint.query()
        .findById([service, endpointId])
        .patch(row);
    else await ChatCommandEndpoint.query().insert(row);
    res.redirect("/Commands");
  } catch (error) {
    next(error);
  }
});

app.post("/Commands/Endpoints/SaveAll", requireSessionUser, requireCsrf, async function(
  req,
  res,
  next
) {
  try {
    const user = sessionUser(req);
    const submitted = Object.values(req.body.endpoints || {});
    if (!submitted.length)
      return res.status(400).send("Keine Command-Einstellungen übermittelt.");

    const channels = await User_Channel.query()
      .where("user_id", user.id)
      .whereIn("service", ["twitch", "youtube"]);
    const guilds = await SythDiscordGuild.query().where("owner_id", user.id);
    const allowed = new Set(
      channels
        .map(channel => channel.service + ":" + channel.channel_id)
        .concat(guilds.map(guild => "discord:" + guild.guild_id))
    );
    const rows = [];
    const seen = new Set();
    for (const endpoint of submitted) {
      const service = String(endpoint.service || "");
      const endpointId = String(endpoint.endpoint_id || "");
      const prefix = String(endpoint.prefix || "").trim();
      const key = service + ":" + endpointId;
      if (
        !["twitch", "youtube", "discord"].includes(service) ||
        !endpointId ||
        !prefix ||
        prefix.length > 10 ||
        /[\u0000-\u001f\s]/.test(prefix)
      )
        return res.status(400).send("Ungültige Command-Einstellung.");
      if (!allowed.has(key))
        return res
          .status(403)
          .send("Dieser Zugangspunkt gehört nicht zu deinem Konto.");
      if (seen.has(key))
        return res.status(400).send("Zugangspunkt wurde mehrfach übermittelt.");
      seen.add(key);
      const enabled = endpoint.commands_enabled;
      rows.push({
        service: service,
        endpoint_id: endpointId,
        owner_id: user.id,
        prefix: prefix,
        commands_enabled: Array.isArray(enabled)
          ? enabled.includes("1")
          : enabled === "1"
      });
    }

    await ChatCommandEndpoint.transaction(async trx => {
      for (const row of rows) {
        const existing = await ChatCommandEndpoint.query(trx).findById([
          row.service,
          row.endpoint_id
        ]);
        if (existing)
          await ChatCommandEndpoint.query(trx)
            .findById([row.service, row.endpoint_id])
            .patch(row);
        else await ChatCommandEndpoint.query(trx).insert(row);
      }
    });
    res.redirect("/Commands");
  } catch (error) {
    next(error);
  }
});

app.post("/Commands/Custom", requireSessionUser, requireCsrf, async function(
  req,
  res,
  next
) {
  try {
    const user = sessionUser(req),
      name = String(req.body.name || "")
        .trim()
        .toLowerCase(),
      response = String(req.body.response_template || "").trim(),
      description = String(req.body.description || "").trim();
    if (
      !/^[a-z0-9_]{1,32}$/.test(name) ||
      response.length > 400 ||
      /[\u0000-\u001f]/.test(response) ||
      description.length > 255
    )
      return res.status(400).send("Ungültiger Custom Command.");
    const row = {
      owner_key: "user:" + user.id,
      owner_id: user.id,
      name: name,
      type: "template",
      response_template: response,
      description: description,
      visible: true,
      enabled: true,
      global_cooldown_seconds: 0,
      user_cooldown_seconds: 0
    };
    const existing = await ChatCommand.query()
      .where("owner_key", row.owner_key)
      .where("name", name)
      .first();
    if (existing)
      await ChatCommand.query()
        .findById(existing.id)
        .patch(row);
    else await ChatCommand.query().insert(row);
    res.redirect("/Commands");
  } catch (error) {
    next(error);
  }
});

app.post(
  "/Commands/Custom/:id/Delete",
  requireSessionUser,
  requireCsrf,
  async function(req, res, next) {
    try {
      const user = sessionUser(req),
        id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1)
        return res.status(400).send("Ungültiger Command.");
      await ChatCommand.query()
        .where("id", id)
        .where("owner_key", "user:" + user.id)
        .delete();
      res.redirect("/Commands");
    } catch (error) {
      next(error);
    }
  }
);

app.get("/Admin/Commands", requireSessionUser, async function(req, res, next) {
  try {
    const user = sessionUser(req);
    if (!isApiAdmin(user))
      return res.status(403).send("Administratorrechte erforderlich.");
    const commands = await ChatCommand.query()
      .where("owner_key", "global")
      .orderBy("name");
    res.render("admin_commands", {
      data: {
        login: user,
        commands: commands,
        csrf_token: createCsrfToken(req)
      }
    });
  } catch (error) {
    next(error);
  }
});

app.post("/Admin/Commands", requireSessionUser, requireCsrf, async function(
  req,
  res,
  next
) {
  try {
    const user = sessionUser(req);
    if (!isApiAdmin(user))
      return res.status(403).send("Administratorrechte erforderlich.");
    const name = String(req.body.name || "")
        .trim()
        .toLowerCase(),
      response = String(req.body.response_template || "").trim(),
      description = String(req.body.description || "").trim();
    if (
      !/^[a-z0-9_]{1,32}$/.test(name) ||
      response.length > 400 ||
      /[\u0000-\u001f]/.test(response) ||
      description.length > 255
    )
      return res.status(400).send("Ungültiger globaler Command.");
    const row = {
      owner_key: "global",
      owner_id: null,
      name: name,
      type: "template",
      response_template: response,
      description: description,
      visible: true,
      enabled: true,
      global_cooldown_seconds: 0,
      user_cooldown_seconds: 0
    };
    const existing = await ChatCommand.query()
      .where("owner_key", "global")
      .where("name", name)
      .first();
    if (existing)
      await ChatCommand.query()
        .findById(existing.id)
        .patch(row);
    else await ChatCommand.query().insert(row);
    res.redirect("/Admin/Commands");
  } catch (error) {
    next(error);
  }
});

app.post(
  "/Admin/Commands/:id/Delete",
  requireSessionUser,
  requireCsrf,
  async function(req, res, next) {
    try {
      const user = sessionUser(req),
        id = Number(req.params.id);
      if (!isApiAdmin(user))
        return res.status(403).send("Administratorrechte erforderlich.");
      if (!Number.isSafeInteger(id) || id < 1)
        return res.status(400).send("Ungültiger Command.");
      await ChatCommand.query()
        .where("id", id)
        .where("owner_key", "global")
        .delete();
      res.redirect("/Admin/Commands");
    } catch (error) {
      next(error);
    }
  }
);

app.get("/Dashboard", async function(req, res) {
  var temp_data = {};
  if (req.session.user) {
    // Schauen ob der User auch Existiert?
    temp_data.login = req.session.user[0];
    temp_data.current = [];
    var temp_token = await Token.query()
      .where("user_id", req.session.user[0].id)
      .eager("[channel]");
    for (let token_index = 0; token_index < temp_token.length; token_index++) {
      const element = temp_token[token_index];
      if (typeof element.channel[0] != "undefined") {
        temp_data.current[token_index] = {
          name: element.channel[0].channel_title,
          service: element.service,
          channel_id: element.service_user
        };
      } else {
        temp_data.current[token_index] = {
          name: i18n.__("No Data!"),
          service: element.service,
          channel_id: element.service_user
        };
      }
    }
    const channelIds = temp_token
      .map(token => token.service_user)
      .filter(Boolean);
    temp_data.video_count = channelIds.length
      ? Number(
          (
            await Video.query()
              .whereIn("owner", channelIds)
              .count("v_id as count")
              .first()
          ).count
        )
      : 0;
    temp_data.playlist_count = channelIds.length
      ? Number(
          (
            await Playlist.query()
              .whereIn("owner", channelIds)
              .count("pl_id as count")
              .first()
          ).count
        )
      : 0;
    temp_data.member_count = channelIds.length
      ? Number(
          (
            await Member.query()
              .whereIn("owner", channelIds)
              .count("* as count")
              .first()
          ).count
        )
      : 0;
    temp_data.csrf_token = createCsrfToken(req);
    res.render("dashboard", { data: temp_data });
  } else {
    temp_data.error = {};
    temp_data.error.code = "Error";
    temp_data.error.text = i18n.__("Something went wrong!");
    res.render("error", { data: temp_data });
  }
});

app.get("/HUD/:channel/:category", async function(req, res, next) {
  var temp_data = {};
  temp_data.error = {};
  temp_data.error.code = "Error";
  temp_data.error.text = i18n.__("Something went wrong!");

  req.app.locals.layout = "hud";
  var param_channel = req.params.channel;
  var param_category = req.params.category;

  if (param_category.startsWith("Rpg")) {
    // RPG HUD
    try {
      var data = await User_Channel.query().where("channel_id", param_channel);
    } catch (e) {
      console.error(e);
      var data = [];
    }
    if (data.length == 0) {
      //! Das ist natürlich quatsch! Aber für RPG bestimmt Okay
      var data = await User_Channel.query().orderBy("created_at");
    }
    if (data.length == 0) {
      res.render("error", { data: temp_data });
      return;
    }
    var temp_data = {};
    temp_data.user = data[0].user_id;
    res.render("hub_" + param_category, { data: temp_data });
    return;
  } else {
    // Service HUD
    try {
      switch (param_category) {
        case "member":
          var data = await User_Channel.query()
            .where("channel_id", param_channel)
            .eager("VIPs");
          data[0][param_category] = data[0]["VIPs"];
          delete data[0]["VIPs"];
          break;
        case "member2":
          var data = await User_Channel.query()
            .where("channel_id", param_channel)
            .eager("VIPs");

          for (let i = 0; i < data[0]["VIPs"].length; i++) {
            const element = data[0]["VIPs"][i];
            if (typeof data[0]["Export"] == "undefined") {
              data[0]["Export"] = [];
            }
            element.level = element.level.replace("~833~ Crew -", "").trim();

            if (typeof data[0]["Export"][element.level] == "undefined") {
              data[0]["Export"][element.level] = [];
            }
            data[0]["Export"][element.level].push(element.member_name);
          }

          data[0][param_category] = data[0]["Export"];
          var tab = [];
          tab[0] = [];
          tab[1] = [];

          var keys = Object.keys(data[0]["Export"]);

          var max_size = 0;
          for (let i = 0; i < keys.length; i++) {
            tab[0].push(keys[i]);
            tab[1].push(keys[i] + ":");
            if (data[0]["Export"][keys[i]].length > max_size) {
              max_size = data[0]["Export"][keys[i]].length;
            }
          }
          for (let i = 0; i < max_size; i++) {
            for (let j = 0; j < keys.length; j++) {
              if (typeof tab[i + 2] == "undefined") {
                tab[i + 2] = [];
              }
              if (typeof data[0]["Export"][keys[j]][i] == "undefined") {
                tab[i + 2].push("");
              } else {
                tab[i + 2].push(data[0]["Export"][keys[j]][i]);
              }
            }
          }
          data[0][param_category] = tab;

          delete data[0]["VIPs"];
          delete data[0]["Export"];
          break;
        case "user":
          var data = await User_Channel.query()
            .where("channel_id", param_channel)
            .eager(param_category);
          break;
        default:
          var data = [];
          data[0] = [];
          data[0][param_category] = [];
          data[0][param_category][0] = "";
      }
    } catch (e) {
      console.error(e);
      var data = [];
    }

    if (data.length > 0) {
      var temp_data = {};
      temp_data.data = [];

      var udata = await User_Channel.query().where("channel_id", param_channel);
      temp_data.user = param_channel; //udata[0].user_id;

      if (param_category == "member2") {
        temp_data.data = data[0][param_category];
      } else {
        for (let index = 0; index < data.length; index++) {
          const element = data[index];
          for (let index = 0; index < element[param_category].length; index++) {
            const element2 = element[param_category][index];
            var tmp_data = {
              name: element2.member_name,
              level: element2.level,
              since: element2.since,
              current: element2.current,
              length_month:
                parseInt(
                  (new Date() - element2.since) / 1000 / 60 / 60 / 24 / 30
                ) + 1
            };
            temp_data.data.push(tmp_data);
          }
          temp_data.data.sort((a, b) => {
            if (a.since < b.since) {
              return -1;
            }
            if (a.since > b.since) {
              return 1;
            }
            return 0;
          });
        }
      }
      console.log(temp_data);
      if (param_category == "member2") {
        res.set("Content-Type", "text/plain");
        res.render("hub_" + param_category, {
          data: temp_data,
          param: req.params,
          layout: false
        });
      } else {
        res.render("hub_" + param_category, {
          data: temp_data,
          param: req.params
        });
      }

      return;
    }
  }
  res.render("error", { data: temp_data });
});

app.get("/Analytics", requireSessionUser, async function(req, res, next) {
  try {
    const user = sessionUser(req);
    const tokens = await Token.query()
      .where("user_id", user.id)
      .select("service_user");
    const ids = tokens.map(token => token.service_user).filter(Boolean);
    const channelAnalytics = ids.length
      ? await ChannelAnalyticsHistory.query()
          .whereIn(
            "id",
            ChannelAnalyticsHistory.query()
              .max("id as id")
              .whereIn("channel_id", ids)
              .groupBy("channel_id")
          )
          .orderBy("timestamp", "desc")
      : [];
    const videoAnalytics = ids.length
      ? await VideoAnalyticsHistory.query()
          .whereIn(
            "id",
            VideoAnalyticsHistory.query()
              .max("id as id")
              .whereIn("channel_id", ids)
              .groupBy("video_id")
          )
          .orderBy("views", "desc")
          .limit(10)
      : [];
    const channels = ids.length
      ? await User_Channel.query()
          .where("user_id", user.id)
          .whereIn("channel_id", ids)
          .select("channel_id", "channel_title")
      : [];
    const videos = ids.length
      ? await Video.query()
          .whereIn("owner", ids)
          .select("owner", "v_id", "title")
      : [];
    const channelNames = new Map(
      channels.map(channel => [channel.channel_id, channel.channel_title])
    );
    const videoTitles = new Map(
      videos.map(video => [video.owner + "\u0000" + video.v_id, video.title])
    );
    const decorateChannel = row => ({
      ...row,
      channel_name: channelNames.get(row.channel_id) || "Unbekannter Kanal"
    });
    const decorateVideo = row => ({
      ...row,
      video_title:
        videoTitles.get(row.channel_id + "\u0000" + row.video_id) ||
        "Nicht mehr verfügbares Video",
      channel_name: channelNames.get(row.channel_id) || "Unbekannter Kanal"
    });
    const sum = (rows, field) =>
      rows.reduce((total, row) => total + (Number(row[field]) || 0), 0);
    res.render("analytics", {
      data: {
        login: user,
        channel_analytics: channelAnalytics.map(decorateChannel),
        video_analytics: videoAnalytics.map(decorateVideo),
        channel_count: channelAnalytics.length,
        total_views: sum(channelAnalytics, "views"),
        total_likes: sum(channelAnalytics, "likes"),
        total_comments: sum(channelAnalytics, "comments")
      }
    });
  } catch (error) {
    next(error);
  }
});

app.get("/Members", async function(req, res) {
  var temp_data = {};
  if (req.session.user) {
    temp_data.login = req.session.user[0];
    var tokens = await Token.query().where("user_id", req.session.user[0].id);
    var channel_ids = tokens.map(t => t.service_user);
    const channels = channel_ids.length
      ? await User_Channel.query()
          .whereIn("channel_id", channel_ids)
          .select("channel_id", "channel_title")
      : [];
    const channelNames = new Map(
      channels.map(channel => [channel.channel_id, channel.channel_title])
    );
    const members = await Member.query()
      .whereIn("owner", channel_ids)
      .orderBy("owner", "asc")
      .orderBy("points", "desc")
      .orderBy("current", "desc")
      .orderBy("level", "asc")
      .orderBy("since", "asc");
    temp_data.members = members.map(member => ({
      channel_name: String(
        channelNames.get(member.owner) || "Unbekannter Kanal"
      ),
      service: member.service,
      member_name: member.member_name,
      level: member.level,
      since: member.since
    }));
    res.render("members", { data: temp_data });
  } else {
    res.redirect("/Login");
  }
});

app.get("/Videos", requireSessionUser, async function(req, res, next) {
  try {
    const user = sessionUser(req),
      q = String(req.query.q || "")
        .trim()
        .slice(0, 100),
      page = Math.max(1, parseInt(req.query.page, 10) || 1),
      size = 24;
    const ids = (
      await Token.query()
        .where("user_id", user.id)
        .select("service_user")
    )
      .map(t => t.service_user)
      .filter(Boolean);
    let query = Video.query()
      .whereIn("owner", ids)
      .orderBy("publishedAt", "desc");
    if (q) query = query.where("title", "like", "%" + q + "%");
    const result = ids.length
      ? await query.page(page - 1, size)
      : { results: [], total: 0 };
    res.render("videos", {
      data: {
        login: user,
        videos: result.results.map(video => ({
          ...video,
          external_url:
            video.service === "youtube"
              ? "https://www.youtube.com/watch?v=" +
                encodeURIComponent(video.v_id)
              : null
        })),
        q,
        page,
        page_count: Math.max(1, Math.ceil(result.total / size)),
        has_previous: page > 1,
        has_next: page * size < result.total,
        previous_page: page - 1,
        next_page: page + 1,
        total: result.total
      }
    });
  } catch (error) {
    next(error);
  }
});

app.get("/Playlists", requireSessionUser, async function(req, res, next) {
  try {
    const user = sessionUser(req),
      q = String(req.query.q || "")
        .trim()
        .slice(0, 100),
      page = Math.max(1, parseInt(req.query.page, 10) || 1),
      size = 24;
    const ids = (
      await Token.query()
        .where("user_id", user.id)
        .select("service_user")
    )
      .map(t => t.service_user)
      .filter(Boolean);
    let query = Playlist.query()
      .whereIn("playlists.owner", ids)
      .leftJoin("playlists_item as first_item", function() {
        this.on("first_item.service", "=", "playlists.service")
          .andOn("first_item.owner", "=", "playlists.owner")
          .andOn("first_item.pl_id", "=", "playlists.pl_id")
          .andOn("first_item.position", "=", 0);
      })
      .leftJoin("videos as first_video", function() {
        this.on("first_video.service", "=", "first_item.service")
          .andOn("first_video.owner", "=", "first_item.owner")
          .andOn("first_video.v_id", "=", "first_item.video_id");
      })
      .select(
        "playlists.*",
        "first_item.video_id as first_video_id",
        "first_video.thumbnail as thumbnail"
      )
      .orderBy("playlists.publishedAt", "desc");
    if (q) query = query.where("playlists.pl_title", "like", "%" + q + "%");
    const result = ids.length
      ? await query.page(page - 1, size)
      : { results: [], total: 0 };
    const itemCounts = ids.length
      ? await PlaylistItem.query()
          .whereIn("owner", ids)
          .select("service", "owner", "pl_id")
          .count("position as video_count")
          .groupBy("service", "owner", "pl_id")
      : [];
    const countByPlaylist = new Map(
      itemCounts.map(item => [
        [item.service, item.owner, item.pl_id].join("\u0000"),
        Number(item.video_count)
      ])
    );
    const playlists = result.results.map(playlist => {
      const key = [playlist.service, playlist.owner, playlist.pl_id].join(
        "\u0000"
      );
      const fallbackThumbnail =
        playlist.service === "youtube" && playlist.first_video_id
          ? "https://i.ytimg.com/vi/" +
            encodeURIComponent(playlist.first_video_id) +
            "/hqdefault.jpg"
          : null;
      return {
        ...playlist,
        thumbnail: playlist.thumbnail || fallbackThumbnail,
        video_count: countByPlaylist.get(key) || 0,
        external_url:
          playlist.service === "youtube"
            ? "https://www.youtube.com/playlist?list=" +
              encodeURIComponent(playlist.pl_id)
            : null
      };
    });
    res.render("playlists", {
      data: {
        login: user,
        playlists,
        q,
        page,
        page_count: Math.max(1, Math.ceil(result.total / size)),
        has_previous: page > 1,
        has_next: page * size < result.total,
        previous_page: page - 1,
        next_page: page + 1,
        total: result.total
      }
    });
  } catch (error) {
    next(error);
  }
});

app.get("/Channels", requireSessionUser, async function(req, res, next) {
  try {
    const user = sessionUser(req);
    const q = String(req.query.q || "")
      .trim()
      .slice(0, 100);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const size = 12;
    let query = User_Channel.query()
      .where("user_id", user.id)
      .orderBy("channel_title", "asc");
    if (q) query = query.where("channel_title", "like", "%" + q + "%");
    const result = await query.page(page - 1, size);
    res.render("channels", {
      data: {
        login: user,
        channels: result.results.map(channel => {
          const service = String(channel.service || "").toLowerCase();
          const external_url =
            service === "youtube"
              ? "https://www.youtube.com/channel/" +
                encodeURIComponent(channel.channel_id)
              : service === "twitch"
              ? "https://www.twitch.tv/" +
                encodeURIComponent(channel.channel_title)
              : null;
          return {
            ...channel,
            external_url,
            external_service:
              service === "youtube"
                ? "YouTube"
                : service === "twitch"
                ? "Twitch"
                : null
          };
        }),
        q,
        page,
        page_count: Math.max(1, Math.ceil(result.total / size)),
        has_previous: page > 1,
        has_next: page * size < result.total,
        previous_page: page - 1,
        next_page: page + 1,
        total: result.total,
        csrf_token: createCsrfToken(req)
      }
    });
  } catch (error) {
    next(error);
  }
});

app.post(
  "/Channels/:service/:channelId/Disconnect",
  requireSessionUser,
  requireCsrf,
  async function(req, res, next) {
    try {
      const user = sessionUser(req),
        service = String(req.params.service || "").toLowerCase(),
        channelId = String(req.params.channelId || "");
      const token = await Token.query().findOne({
        user_id: user.id,
        service: service,
        service_user: channelId
      });
      if (!token)
        return res.status(404).render("error", {
          data: {
            login: user,
            error: {
              code: "Verbindung nicht gefunden",
              text:
                "Diese OAuth-Verbindung gehört nicht zu deinem Konto oder existiert nicht mehr."
            }
          }
        });
      await revokeOAuthToken(token);
      await Token.transaction(async trx => {
        await Token.query(trx).deleteById(token.id);
        await User_Channel.query(trx)
          .where({ user_id: user.id, service: service, channel_id: channelId })
          .delete();
      });
      res.redirect("/Dashboard?disconnected=1");
    } catch (error) {
      next(error);
    }
  }
);

app.get("/health", function(req, res) {
  res.status(200).json({
    status: "ok",
    service: package_info.name,
    version: package_info.version
  });
});

app.get("/", function(req, res) {
  console.log("http://" + req.headers.host + req.url);
  var temp_data = {};
  res.render("home", { data: temp_data });
});

app.use(function(req, res) {
  if (req.path.indexOf("/api/v1/") === 0) {
    return res.status(404).json({ error: "endpoint_not_found" });
  }
  res.status(404).render("error", {
    data: {
      login: sessionUser(req),
      request_id: req.requestId,
      error: {
        code: "Seite nicht gefunden",
        text: "Die angeforderte Seite existiert nicht oder wurde verschoben."
      }
    }
  });
});

app.use(function(error, req, res, next) {
  console.error(
    JSON.stringify({
      event: "http_error",
      request_id: req.requestId,
      method: req.method,
      path: req.path,
      message: error.message
    })
  );
  if (res.headersSent) return next(error);
  if (req.path.indexOf("/api/v1/") === 0) {
    return res
      .status(500)
      .json({ error: "internal_server_error", requestId: req.requestId });
  }
  res.status(500).render("error", {
    data: {
      login: sessionUser(req),
      request_id: req.requestId,
      error: {
        code: "Etwas ist schiefgelaufen",
        text:
          "Bitte versuche es erneut. Falls der Fehler bleibt, nenne dem Support die Request-ID."
      }
    }
  });
});

server.listen(PORT, () => console.log("Webinterface running! Port: " + PORT));
