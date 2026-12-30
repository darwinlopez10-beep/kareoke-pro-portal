export interface GoogleProfile {
  subject: string;
  name: string;
  email: string;
  picture?: string;
}

function envValue(name: string) {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return env?.[name]?.trim() || '';
}

export function getFirebaseConfig() {
  return {
    apiKey: envValue('VITE_FIREBASE_API_KEY') || 'AIzaSyCEpI7Vnb47L12HT1fkEC9Khzl6J8LBwyw',
    authDomain: envValue('VITE_FIREBASE_AUTH_DOMAIN') || 'karaoke-pro-1f866.firebaseapp.com',
    projectId: envValue('VITE_FIREBASE_PROJECT_ID') || 'karaoke-pro-1f866',
    storageBucket: envValue('VITE_FIREBASE_STORAGE_BUCKET') || 'karaoke-pro-1f866.firebasestorage.app',
    messagingSenderId: envValue('VITE_FIREBASE_MESSAGING_SENDER_ID') || '100351401696',
    appId: envValue('VITE_FIREBASE_APP_ID') || '1:100351401696:web:f7420c358e18523696fa85',
  };
}

export function isGoogleAuthConfigured() {
  const config = getFirebaseConfig();
  return Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);
}

export async function signInWithGoogle(): Promise<GoogleProfile> {
  const config = getFirebaseConfig();
  if (!isGoogleAuthConfigured()) {
    throw new Error('google_not_configured');
  }

  const [{ getApp, getApps, initializeApp }, { GoogleAuthProvider, getAuth, signInWithPopup }] =
    await Promise.all([import('firebase/app'), import('firebase/auth')]);

  const app = getApps().length ? getApp() : initializeApp(config);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  // Inside the AI Studio preview iframe Google cannot load, so open the
  // published app in a new tab. There the user taps Continuar con Google
  // once more, which gives the browser the user gesture a popup needs.
  if (window.self !== window.top) {
    window.open('https://karaoke-pro-dual-screen.ai.studio/?auth=google', '_blank', 'noopener');
    throw new Error('google_redirect_started');
  }

  // Popup, not full-page redirect: this app is served from ai.studio while
  // Firebase's auth handler lives on firebaseapp.com. Chrome partitions
  // that cross-domain storage, so after a redirect getRedirectResult()
  // came back empty and the user landed on the login screen again.
  // The popup returns the signed-in user directly to this page.
  const result = await signInWithPopup(auth, provider);
  const user = result.user;
  if (!user.email) throw new Error('google_missing_email');

  return {
    subject: user.uid,
    email: user.email.trim().toLowerCase(),
    name: user.displayName || user.email.split('@')[0] || 'Karaoke Pro',
    picture: user.photoURL || undefined,
  };
}

export async function registerWithEmail(
  name: string,
  email: string,
  password: string
): Promise<GoogleProfile> {
  const config = getFirebaseConfig();
  const [{ getApp, getApps, initializeApp }, { createUserWithEmailAndPassword, getAuth, updateProfile }] =
    await Promise.all([import('firebase/app'), import('firebase/auth')]);
  const app = getApps().length ? getApp() : initializeApp(config);
  const auth = getAuth(app);
  const result = await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  if (name.trim()) {
    await updateProfile(result.user, { displayName: name.trim() }).catch(() => undefined);
  }
  return {
    subject: result.user.uid,
    email: (result.user.email || email).trim().toLowerCase(),
    name: name.trim() || result.user.displayName || email.split('@')[0],
    picture: result.user.photoURL || undefined,
  };
}

export async function loginWithEmail(email: string, password: string): Promise<GoogleProfile> {
  const config = getFirebaseConfig();
  const [{ getApp, getApps, initializeApp }, { getAuth, signInWithEmailAndPassword }] =
    await Promise.all([import('firebase/app'), import('firebase/auth')]);
  const app = getApps().length ? getApp() : initializeApp(config);
  const auth = getAuth(app);
  const result = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  return {
    subject: result.user.uid,
    email: (result.user.email || email).trim().toLowerCase(),
    name: result.user.displayName || email.split('@')[0],
    picture: result.user.photoURL || undefined,
  };
}
