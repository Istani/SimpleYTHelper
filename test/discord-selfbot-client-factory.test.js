import assert from 'node:assert/strict';
import test from 'node:test';
import { createDiscordSelfbotClientFactory } from '../src/discord-adapter/discord-selfbot-client-factory.js';

test('creates a selfbot client without an outbound-message configuration', () => {
  const constructed = [];
  const cacheSettings = [];
  class FakeClient {
    constructor(options) { constructed.push(options); }
  }
  const FakeOptions = {
    defaultMakeCacheSettings: { MessageManager: 200, ChannelManager: { sweepInterval: 3600 } },
    defaultSweeperSettings: { threads: { interval: 3600, lifetime: 14400 } },
    cacheWithLimits(settings) { cacheSettings.push(settings); return 'bounded-cache-factory'; },
  };

  const factory = createDiscordSelfbotClientFactory({ Client: FakeClient, Options: FakeOptions });
  const client = factory({ settings: { listenMessages: true, allowOutboundMessages: false } });

  assert.ok(client instanceof FakeClient);
  assert.equal(cacheSettings.length, 1);
  assert.deepEqual({ ...cacheSettings[0], UserManager: undefined }, {
    MessageManager: 0,
    ChannelManager: { sweepInterval: 3600 },
    ReactionManager: 0,
    ReactionUserManager: 0,
    UserManager: undefined,
  });
  assert.equal(cacheSettings[0].UserManager.maxSize, 1);
  const self = { id: 'self-user' };
  self.client = { user: self };
  assert.equal(cacheSettings[0].UserManager.keepOverLimit(self), true);
  assert.equal(cacheSettings[0].UserManager.keepOverLimit({ id: 'other-user', client: self.client }), false);
  assert.deepEqual(constructed, [{
    checkUpdate: false,
    makeCache: 'bounded-cache-factory',
    sweepers: {
      threads: { interval: 3600, lifetime: 14400 },
      messages: { interval: 300, lifetime: 300 },
    },
  }]);
});
