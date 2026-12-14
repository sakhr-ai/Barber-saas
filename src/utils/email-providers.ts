// Edit this list to add or remove accepted email providers. Domains must be lowercase.
export const ALLOWED_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com",
  "outlook.com", "outlook.de", "hotmail.com", "hotmail.de", "live.com", "live.de", "msn.com",
  "yahoo.com", "yahoo.de", "ymail.com",
  "icloud.com", "me.com", "mac.com",
  "aol.com",
  "proton.me", "protonmail.com",
  "gmx.com", "gmx.net", "gmx.de", "web.de",
  "t-online.de", "freenet.de",
  "mail.com", "zoho.com",
]);

export function isAllowedEmailProvider(email: string) {
  const domain = email.trim().toLowerCase().split("@").at(-1) ?? "";
  return ALLOWED_EMAIL_DOMAINS.has(domain);
}
