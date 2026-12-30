/** Links the owner hands out: an invite to make an account, or a way to set a new password.
 * The token goes after a #, so it never reaches the server's access log. */

const PATHS = { invite: "/join", reset: "/reset-password" } as const;

export function linkUrl(link: { kind: "invite" | "reset"; token: string }, origin = window.location.origin): string {
  return `${origin}${PATHS[link.kind]}#${link.token}`;
}

/** The token in a link's address ("#abc" → "abc"), or "" without one. */
export function tokenFromHash(hash: string): string {
  return decodeURIComponent(hash.replace(/^#/, "")).trim();
}
