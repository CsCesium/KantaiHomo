/** Shared RDB and KV namespace. Keep this pure so the draft needs no platform imports. */
export function sanitizeUserKey(userKey: string): string {
  const s = (userKey ?? '').trim().replace(/[^0-9a-zA-Z_-]/g, '_');
  return s.length > 0 ? s.slice(0, 64) : 'default';
}
