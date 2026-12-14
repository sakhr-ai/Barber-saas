type ErrorDetails = { code?: unknown; message?: unknown };

export function formatAdminError(action: string, error: unknown) {
  const details = error && typeof error === "object" ? error as ErrorDetails : undefined;
  const code = typeof details?.code === "string" ? details.code : "";
  const message = error instanceof Error
    ? error.message
    : typeof details?.message === "string" ? details.message : "";
  const normalized = message.toLowerCase();

  let cause = message || "Unexpected server error. Check the server logs.";
  if (code === "23505" && normalized.includes("shops_slug_key")) {
    cause = "That shop URL is already in use. Choose a different URL.";
  } else if (code === "23505") {
    cause = "A value that must be unique is already in use.";
  } else if (code === "23503") {
    cause = "A related record is missing or invalid.";
  } else if (code === "23502") {
    cause = "A required value is missing.";
  } else if (code === "42501" || code === "401" || code === "403") {
    cause = "Supabase denied this operation. Check the platform-admin access and server configuration.";
  } else if (code === "42P01" || code === "PGRST205") {
    cause = "A required database table is missing. Apply the latest schema and migrations.";
  } else if (code === "42703" || code === "PGRST204") {
    cause = "The database schema is behind the app. Apply the latest migrations.";
  } else if (normalized.includes("weak_password")) {
    cause = "The temporary password does not meet the Supabase password policy.";
  } else if (normalized.includes("invalid_email")) {
    cause = "The owner email was rejected by Supabase Auth.";
  }

  const safeDetail = message && cause !== message ? ` Details: ${message}` : "";
  const errorCode = code ? ` (code ${code})` : "";
  return `${action} failed: ${cause}${safeDetail}${errorCode}`;
}
