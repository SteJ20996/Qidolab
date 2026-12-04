// Optional accounts. Keep `enabled: false` until every step in docs/accounts-setup.md is
// done. While it is false, no page shows a sign-in button or contacts the account API.
export const ACCOUNTS = Object.freeze({
  enabled: false,
  // The public site key of the Cloudflare Turnstile widget made for qidolab.com.
  turnstileSiteKey: '0x4AAAAAAGgIQDoU797SEKUh',
  // Where players write to recover an account, from their registered address.
  supportEmail: 'hello@quidence.com',
});
