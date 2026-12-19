// Each browser gets a random id. That id is the *name* of its agent, so every
// user talks to their own Durable Object. Passing ?user=<id> opens the same
// agent from another tab or device, which is handy for seeing real-time sync.

const KEY = "agent-demo-user";
const VALID = /^[a-z0-9-]{3,40}$/i;

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function write(id: string) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* storage can be blocked (private mode); the id just won't survive a reload */
  }
}

function generate(): string {
  return crypto.randomUUID(); // 36 chars (122 random bits): not guessable
}

export function getUserId(): string {
  const fromUrl = new URLSearchParams(location.search).get("user");
  if (fromUrl && VALID.test(fromUrl)) {
    write(fromUrl);
    return fromUrl;
  }
  const stored = read();
  if (stored && VALID.test(stored)) return stored;
  const id = generate();
  write(id);
  return id;
}

export function createNewUserId(): string {
  const id = generate();
  write(id);
  return id;
}

export function shareUrl(id: string): string {
  return `${location.origin}${location.pathname}?user=${id}`;
}