import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously, type User } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import firebaseConfig from './firebase-applet-config.json';
export const isPortableLocalDevelopment =
  (import.meta as { env?: { MODE?: string } }).env?.MODE === 'portable-local';

// Initialize Firebase App
const app = initializeApp(isPortableLocalDevelopment ? {
  projectId: 'demo-smartroom-local',
  apiKey: 'demo-smartroom-local-key',
  appId: 'demo-smartroom-local-app',
} : firebaseConfig);

// Initialize Firestore using the designated Cloud Database ID to bypass the applet constraints
export const db = isPortableLocalDevelopment ? getFirestore(app) : getFirestore(app, firebaseConfig.firestoreDatabaseId);
if (isPortableLocalDevelopment) connectFirestoreEmulator(db, '127.0.0.1', 8080);

// Initialize Firebase Auth
export const auth = getAuth(app);
if (isPortableLocalDevelopment) connectAuthEmulator(auth, 'http://127.0.0.1:9099');

let pendingSignIn: Promise<User> | undefined;

export function ensureFirebaseUser(): Promise<User> {
  pendingSignIn ??= auth.authStateReady()
    .then(async () => auth.currentUser ?? (await signInAnonymously(auth)).user)
    .finally(() => { pendingSignIn = undefined; });
  return pendingSignIn;
}

// Initialize Cloud Functions for trusted server-side admin operations
export const functions = getFunctions(app);
if (isPortableLocalDevelopment) connectFunctionsEmulator(functions, '127.0.0.1', 5001);

// Standardized Operation Types for Error Logging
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
  }
}

// Standardized Firestore Error Handler
export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Connection Validation Code
export async function testFirestoreConnection() {
  try {
    // Attempt standard read to confirm Firestore network access
    await getDocFromServer(doc(db, 'test-connection-doc', 'ping'));
    console.log("Firestore connection successfully verified.");
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration: Client is offline.");
    } else {
      console.log("Firestore ping responded (ignore permissions/not found errors since they indicate online handshake):", error);
    }
  }
}
