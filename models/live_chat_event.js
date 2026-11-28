const moment = require("moment");
const { Model } = require("objection");
const Knex = require("knex");
const knex = Knex(require("../knexfile.js"));
Model.knex(knex);

class LiveChatEvent extends Model {
  static get tableName() {
    return "live_chat_event";
  }

  static get idColumn() {
    return "id";
  }

  // Objection must know that this MySQL JSON column accepts an object.
  // Otherwise Knex interprets object keys as SQL column names.
  static get jsonAttributes() {
    return ["details"];
  }

  $beforeInsert() {
    this.$beforeUpdate();
    this.created_at = moment().format("YYYY-MM-DD HH:mm:ss");
  }

  $beforeUpdate() {
    this.updated_at = moment().format("YYYY-MM-DD HH:mm:ss");
  }
}

module.exports = LiveChatEvent;
