const { Model } = require("objection");
const Knex = require("knex");
const knex = Knex(require("../knexfile.js"));
Model.knex(knex);

class SythKwmediaSocketLog extends Model {
  static get tableName() {
    return "syth_kwmedia_socket_log";
  }
  static get idColumn() {
    return "id";
  }
}
module.exports = SythKwmediaSocketLog;
