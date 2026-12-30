const jwt = require("jsonwebtoken");

// Unsubscribe links have their own secret, so they can never double as logins.
const signUnsubscribeToken = ({ email, campaignId }) =>
  jwt.sign({ email, campaignId }, process.env.UNSUBSCRIBE_SECRET, { expiresIn: "90d" });

// Links sent before the split were signed with the old JWT_SECRET. This is the
// only place UNSUBSCRIBE_OLD_SECRET is read. Treat what those tokens contain as
// untrusted: the old secret is in git history, so anyone could have made one.
const verifyUnsubscribeToken = (token) => {
  const secrets = [process.env.UNSUBSCRIBE_SECRET, process.env.UNSUBSCRIBE_OLD_SECRET].filter(Boolean);
  for (const secret of secrets) {
    let decoded;
    try {
      decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
    } catch {
      continue;
    }
    const { email, campaignId } = decoded;
    if (typeof email === "string" && email && typeof campaignId === "string") {
      return { email: email.toLowerCase(), campaignId };
    }
  }
  throw new Error("Invalid unsubscribe link");
};

module.exports = { signUnsubscribeToken, verifyUnsubscribeToken };
