// Secrets come from environment variables only. If one is missing the server
// refuses to start instead of running with a guessable default.
const REQUIRED = ['MONGODB_URI', 'JWT_SECRET', 'UNSUBSCRIBE_SECRET'];

const assertRequiredEnv = (env = process.env) => {
  const missing = REQUIRED.filter((name) => !env[name] || !env[name].trim());
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  // Sharing a value would let an unsubscribe secret sign admin logins
  for (const name of ['UNSUBSCRIBE_SECRET', 'UNSUBSCRIBE_OLD_SECRET']) {
    if (env[name] && env[name] === env.JWT_SECRET) {
      throw new Error(`${name} must be different from JWT_SECRET. Set a new JWT_SECRET.`);
    }
  }
};

module.exports = { assertRequiredEnv };
