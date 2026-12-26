import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updatePassword,
  updateProfile,
  signOut,
} from 'firebase/auth';
import { getFirestore, initializeFirestore, enableNetwork, doc, getDocFromServer } from 'firebase/firestore';
import publicFirebaseConfig from '../../firebase-applet-config.json';

// The web API key is not stored in the repository. Supply it at build/run time
// with the VITE_FIREBASE_API_KEY environment variable (see .env.example).
const apiKey = (import.meta.env.VITE_FIREBASE_API_KEY ?? '').trim();
if (!apiKey) {
  console.error(
    'Missing VITE_FIREBASE_API_KEY. Firebase sign-in and Firestore calls will fail until it is set.',
  );
}

const firebaseConfig = { ...publicFirebaseConfig, apiKey };

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
function createFirestoreDb() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}
export const db = createFirestoreDb();
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

export const signInWithEmail = (email: string, password: string) =>
  signInWithEmailAndPassword(auth, email.trim(), password);

export async function signUpWithEmail(email: string, password: string, displayName: string) {
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = displayName.trim().slice(0, 100);
  if (cleanName) {
    await updateProfile(credential.user, { displayName: cleanName }).catch(() => {});
  }
  await sendEmailVerification(credential.user).catch(() => {});
  return credential;
}

export async function resendVerificationEmail() {
  if (!auth.currentUser) {
    throw new Error('Please sign in first.');
  }
  await sendEmailVerification(auth.currentUser);
}

export const requestPasswordReset = (email: string) =>
  sendPasswordResetEmail(auth, email.trim());

export async function changeUserPassword(newPassword: string) {
  if (!auth.currentUser) {
    throw new Error('Please sign in first.');
  }
  const hasPasswordProvider = auth.currentUser.providerData.some(
    (p) => p.providerId === 'password',
  );
  if (!hasPasswordProvider) {
    throw new Error(
      'Password changes are only available for email/password accounts. Manage your password in Google Account settings.',
    );
  }
  await updatePassword(auth.currentUser, newPassword);
}

export const logOut = () => signOut(auth);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Formats thrown errors safely for UI banners/alerts without exposing raw JSON payloads or auth metadata.
 */
export function formatUserError(
  error: unknown,
  fallback = 'An unexpected error occurred.',
): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as { error?: unknown };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      const inner = parsed.error.trim();
      if (inner.includes('permission-denied') || inner.includes('Missing or insufficient permissions')) {
        return 'Permission denied. Please verify your signed-in account and try again.';
      }
      if (
        inner.includes('the client is offline') ||
        inner.includes('Could not reach Cloud Firestore') ||
        inner.includes('unavailable')
      ) {
        return 'Could not connect to Cloud Firestore. Check your internet connection, VPN, or browser extensions and try again.';
      }
      return inner;
    }
  } catch {
    // Plain error string
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Sign-in was canceled before completion.';
  }
  if (raw.includes('auth/popup-blocked')) {
    return 'Your browser blocked the sign-in popup. Please allow popups and try again.';
  }
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password') || raw.includes('auth/user-not-found')) {
    return 'Incorrect email or password. Please try again or reset your password.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Choose a stronger password with at least 6 characters.';
  }
  if (raw.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (raw.includes('auth/too-many-requests')) {
    return 'Too many attempts. Please wait a minute and try again.';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Email & password sign-in is not enabled in the Firebase console yet. Enable it under Authentication → Sign-in method, or use Continue with Google.';
  }
  if (raw.includes('auth/requires-recent-login')) {
    return 'For security, please sign out and sign back in before completing this action.';
  }
  if (raw.includes('auth/user-token-expired')) {
    return 'Your session expired. Please sign in again.';
  }
  if (raw.includes('auth/network-request-failed')) {
    return 'Network error communicating with authentication service. Check your connection and try again.';
  }
  if (
    raw.includes('the client is offline') ||
    raw.includes('Could not reach Cloud Firestore') ||
    raw.includes('unavailable')
  ) {
    return 'Could not connect to Cloud Firestore. Check your internet connection, VPN, or browser extensions and try again.';
  }
  if (raw.includes('Missing or insufficient permissions')) {
    return 'Permission denied. Please verify your signed-in account and try again.';
  }
  return raw;
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      try {
        await enableNetwork(db);
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (retryError) {
        if (retryError instanceof Error && retryError.message.includes('the client is offline')) {
          console.error('Please check your Firebase configuration.');
        }
      }
    }
  }
}

void testConnection();

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User must be signed in.');
  }
  const makeHeaders = (idToken: string) => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${idToken}`);
    if (typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return headers;
  };
  const token = await user.getIdToken();
  if (!token) {
    throw new Error('Unable to retrieve authentication token.');
  }
  const response = await fetch(input, { ...init, headers: makeHeaders(token) });
  if (response.status === 401 && auth.currentUser) {
    const refreshed = await auth.currentUser.getIdToken(true);
    if (refreshed) {
      return fetch(input, { ...init, headers: makeHeaders(refreshed) });
    }
  }
  return response;
}
