export interface LocalAccount {
  name: string;
  email: string;
  createdAt: number;
}

interface StoredAccount extends LocalAccount {
  salt?: string;
  passwordHash?: string;
  iterations?: number;
  provider?: 'email' | 'google';
  subject?: string;
  picture?: string;
}

interface StoredSession {
  email: string;
  expiresAt: number;
}

export type AuthErrorCode =
  | 'invalid_name'
  | 'invalid_email'
  | 'weak_password'
  | 'password_mismatch'
  | 'email_exists'
  | 'invalid_credentials'
  | 'storage_unavailable';

export class AuthError extends Error {
  code: AuthErrorCode;

  constructor(code: AuthErrorCode) {
    super(code);
    this.code = code;
  }
}

const USERS_KEY = 'karaoke_pro_local_users_v1';
const SESSION_KEY = 'karaoke_pro_local_session_v1';
const SESSION_DAYS = 30;
const PBKDF2_ITERATIONS = 120_000;

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function readUsers(): Record<string, StoredAccount> {
  try {
    const raw = window.localStorage.getItem(USERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StoredAccount>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeUsers(users: Record<string, StoredAccount>) {
  try {
    window.localStorage.setItem(USERS_KEY, JSON.stringify(users));
  } catch {
    throw new AuthError('storage_unavailable');
  }
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return window.btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = window.atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function hashPassword(password: string, salt: Uint8Array, iterations: number) {
  const encoder = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt,
      iterations,
    },
    keyMaterial,
    256
  );
  return bytesToBase64(new Uint8Array(derived));
}

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function saveSession(email: string) {
  const session: StoredSession = {
    email,
    expiresAt: Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000,
  };
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    throw new AuthError('storage_unavailable');
  }
}

export function getCurrentAccount(): LocalAccount | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as StoredSession;
    if (!session.email || session.expiresAt <= Date.now()) {
      window.localStorage.removeItem(SESSION_KEY);
      return null;
    }
    const account = readUsers()[normalizeEmail(session.email)];
    if (!account) return null;
    return {
      name: account.name,
      email: account.email,
      createdAt: account.createdAt,
    };
  } catch {
    return null;
  }
}

export async function registerAccount(
  name: string,
  emailInput: string,
  password: string,
  confirmPassword: string
): Promise<LocalAccount> {
  const cleanName = name.trim().replace(/\s+/g, ' ');
  const email = normalizeEmail(emailInput);

  if (cleanName.length < 2) throw new AuthError('invalid_name');
  if (!isValidEmail(email)) throw new AuthError('invalid_email');
  if (password.length < 8) throw new AuthError('weak_password');
  if (password !== confirmPassword) throw new AuthError('password_mismatch');

  const users = readUsers();
  if (users[email]) throw new AuthError('email_exists');

  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const passwordHash = await hashPassword(password, salt, PBKDF2_ITERATIONS);
  const account: StoredAccount = {
    name: cleanName,
    email,
    createdAt: Date.now(),
    salt: bytesToBase64(salt),
    passwordHash,
    iterations: PBKDF2_ITERATIONS,
  };

  users[email] = account;
  writeUsers(users);
  saveSession(email);

  return { name: account.name, email: account.email, createdAt: account.createdAt };
}

export async function loginAccount(emailInput: string, password: string): Promise<LocalAccount> {
  const email = normalizeEmail(emailInput);
  if (!isValidEmail(email) || !password) throw new AuthError('invalid_credentials');

  const account = readUsers()[email];
  if (!account || !account.salt || !account.passwordHash) {
    throw new AuthError('invalid_credentials');
  }

  const candidateHash = await hashPassword(
    password,
    base64ToBytes(account.salt),
    account.iterations || PBKDF2_ITERATIONS
  );
  if (!constantTimeEqual(candidateHash, account.passwordHash)) {
    throw new AuthError('invalid_credentials');
  }

  saveSession(email);
  return { name: account.name, email: account.email, createdAt: account.createdAt };
}

export function logoutAccount() {
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing else to clear if storage is unavailable.
  }
}


export function saveGoogleAccount(profile: {
  subject: string;
  name: string;
  email: string;
  picture?: string;
}): LocalAccount {
  const email = normalizeEmail(profile.email);
  if (!isValidEmail(email) || !profile.subject) throw new AuthError('invalid_credentials');

  const users = readUsers();
  const existing = users[email];
  const account: StoredAccount = {
    name: profile.name.trim() || existing?.name || email.split('@')[0],
    email,
    createdAt: existing?.createdAt || Date.now(),
    salt: existing?.salt,
    passwordHash: existing?.passwordHash,
    iterations: existing?.iterations,
    provider: 'google',
    subject: profile.subject,
    picture: profile.picture,
  };

  users[email] = account;
  writeUsers(users);
  saveSession(email);
  return { name: account.name, email: account.email, createdAt: account.createdAt };
}
