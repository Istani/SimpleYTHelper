exports.up = function(knex) {
  return knex.schema.createTable("syth_kwmedia_socket_log", function(t) {
    t.bigIncrements("id");
    t.string("connection_id", 64)
      .notNullable()
      .index();
    t.integer("api_key_id")
      .notNullable()
      .index();
    t.integer("owner_id")
      .notNullable()
      .index();
    t.string("remote_address", 45).notNullable();
    t.string("channel_id", 255).notNullable();
    t.string("channel_title", 255).nullable();
    t.timestamp("connected_at").notNullable();
    t.timestamp("joined_at")
      .notNullable()
      .defaultTo(knex.fn.now());
    t.timestamp("disconnected_at").nullable();
    t.index(["owner_id", "joined_at"]);
    t.index(["api_key_id", "joined_at"]);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable("syth_kwmedia_socket_log");
};
