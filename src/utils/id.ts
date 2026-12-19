/** Collision-proof suffix for client-generated ids (messages, pages, uploads). */

// crypto.randomUUID is only defined in secure contexts (HTTPS/localhost);
// getRandomValues works everywhere, including plain-HTTP dev deployments.
export function shortId(): string {
  const bytes = new Uint8Array(4);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = (Math.random() * 256) | 0;
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
