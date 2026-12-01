import { initializeApp, FirebaseApp } from 'firebase/app';
import { Auth, getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  doc,
  Firestore,
  getDocFromServer,
  getFirestore,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { PilotProfile } from '../shared/types.ts';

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
  };
}

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: authInstance?.currentUser?.uid || null,
      email: authInstance?.currentUser?.email || null,
      emailVerified: authInstance?.currentUser?.emailVerified || null,
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function initFirebaseIfConfigured(): Promise<{ enabled: boolean; auth: Auth | null; db: Firestore | null }> {
  if (dbInstance && authInstance) {
    return { enabled: true, auth: authInstance, db: dbInstance };
  }
  try {
    const resp = await fetch('/api/firebase-config');
    if (!resp.ok) return { enabled: false, auth: null, db: null };
    const json = await resp.json();
    if (!json?.configured || !json?.config?.apiKey) {
      return { enabled: false, auth: null, db: null };
    }
    appInstance = initializeApp(json.config);
    authInstance = getAuth(appInstance);
    dbInstance = json.config.firestoreDatabaseId
      ? getFirestore(appInstance, json.config.firestoreDatabaseId)
      : getFirestore(appInstance);

    try {
      await getDocFromServer(doc(dbInstance, 'test', 'connection'));
    } catch (err) {
      if (err instanceof Error && err.message.includes('the client is offline')) {
        console.warn('Firestore offline check warning:', err.message);
      }
    }
    return { enabled: true, auth: authInstance, db: dbInstance };
  } catch {
    return { enabled: false, auth: null, db: null };
  }
}

export async function signInWithGoogleFirebase(): Promise<{ uid: string; email: string | null; displayName: string | null } | null> {
  if (!authInstance) return null;
  const provider = new GoogleAuthProvider();
  const res = await signInWithPopup(authInstance, provider);
  return {
    uid: res.user.uid,
    email: res.user.email,
    displayName: res.user.displayName,
  };
}

export async function signOutFirebase(): Promise<void> {
  if (authInstance) await signOut(authInstance);
}

export async function syncProfileToFirestore(profile: PilotProfile): Promise<void> {
  if (!dbInstance || !authInstance?.currentUser) return;
  const path = `users/${profile.userId}`;
  try {
    await setDoc(
      doc(dbInstance, 'users', profile.userId),
      {
        ...profile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
