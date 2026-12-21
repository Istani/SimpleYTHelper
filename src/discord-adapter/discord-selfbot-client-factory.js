import { Client, Options } from 'discord.js-selfbot-v13';

export const SELFBOT_MESSAGE_CACHE_LIMIT = 0;
export const SELFBOT_USER_CACHE_LIMIT = 1;
export const SELFBOT_MESSAGE_SWEEP_INTERVAL_SECONDS = 300;
export const SELFBOT_MESSAGE_LIFETIME_SECONDS = 300;

function keepSelfUser(user) {
  return Boolean(user?.id && user.id === user.client?.user?.id);
}

/**
 * The selfbot library has its own gateway implementation. This factory deliberately
 * exposes no send helper and only creates an inbound-capable client for the shared runtime.
 */
export function createDiscordSelfbotClientFactory({ Client: SelfbotClient = Client, Options: SelfbotOptions = Options } = {}) {
  const cacheSettings = {
    ...SelfbotOptions.defaultMakeCacheSettings,
    // Messages are persisted immediately. Keeping up to 200 messages for every
    // channel multiplied that cache across every selfbot account and guild.
    MessageManager: SELFBOT_MESSAGE_CACHE_LIMIT,
    ReactionManager: 0,
    ReactionUserManager: 0,
    // Full-sync users are already persisted. Keep the logged-in account plus at
    // most one transient user (LimitedCollection can exceed maxSize by one when
    // the sole existing entry is protected by keepOverLimit).
    UserManager: { maxSize: SELFBOT_USER_CACHE_LIMIT, keepOverLimit: keepSelfUser },
  };
  return () => new SelfbotClient({
    checkUpdate: false,
    makeCache: SelfbotOptions.cacheWithLimits(cacheSettings),
    sweepers: {
      ...SelfbotOptions.defaultSweeperSettings,
      // Defence in depth for message-like objects inserted by library internals.
      messages: {
        interval: SELFBOT_MESSAGE_SWEEP_INTERVAL_SECONDS,
        lifetime: SELFBOT_MESSAGE_LIFETIME_SECONDS,
      },
    },
  });
}
