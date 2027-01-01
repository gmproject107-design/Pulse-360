import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updatePassword,
  signOut,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  serverTimestamp,
  collection,
  addDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { AccessLevel, AccessScope, Cadence } from '../shared/types';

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

const isConfigured =
  firebaseConfig.projectId &&
  firebaseConfig.projectId !== 'remixed-project-id' &&
  firebaseConfig.apiKey;

const app = isConfigured
  ? getApps().length
    ? getApp()
    : initializeApp(firebaseConfig)
  : null;

export const auth = app ? getAuth(app) : null;

export const db = app
  ? firebaseConfig.firestoreDatabaseId &&
    firebaseConfig.firestoreDatabaseId !== '(default)'
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app)
  : null;

export function mapEmployeeCodeToInternalEmail(employeeCode: string): string {
  return `${employeeCode.trim().toUpperCase().replace(/\s+/g, '').toLowerCase()}@users.pulse360.internal`;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

/**
 * Mirrors Employee-Code credential into Firebase Auth using `<employee_code>@users.pulse360.internal`
 * when Firebase Email/Password sign-in is enabled. Never throws if provider is not toggled on yet.
 */
export async function syncFirebaseMappedEmployeeAuth(params: {
  employeeCode: string;
  password: string;
  createIfMissing?: boolean;
}): Promise<{ synced: boolean; user: User | null }> {
  if (!auth) return { synced: false, user: null };
  const mappedEmail = mapEmployeeCodeToInternalEmail(params.employeeCode);
  try {
    const cred = await signInWithEmailAndPassword(auth, mappedEmail, params.password);
    return { synced: true, user: cred.user };
  } catch {
    if (params.createIfMissing) {
      try {
        const cred = await createUserWithEmailAndPassword(auth, mappedEmail, params.password);
        return { synced: true, user: cred.user };
      } catch {
        return { synced: false, user: null };
      }
    }
    return { synced: false, user: null };
  }
}

export async function updateFirebaseMappedEmployeePassword(
  employeeCode: string,
  newPassword: string,
): Promise<boolean> {
  if (!auth) return false;
  try {
    if (auth.currentUser) {
      await updatePassword(auth.currentUser, newPassword);
      return true;
    }
    const mappedEmail = mapEmployeeCodeToInternalEmail(employeeCode);
    await createUserWithEmailAndPassword(auth, mappedEmail, newPassword);
    return true;
  } catch {
    return false;
  }
}

export async function signOutFirebase(): Promise<void> {
  if (auth) {
    await signOut(auth);
  }
}

export async function recordParticipationReceiptInFirestore(
  uid: string,
  cadence: Cadence,
  periodKey: string,
): Promise<void> {
  if (!db || !auth?.currentUser) return;
  const receiptId = `${uid}_${cadence}_${periodKey}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  const receiptPath = `participation_receipts/${receiptId}`;
  try {
    await setDoc(doc(db, 'participation_receipts', receiptId), {
      uid: auth.currentUser.uid,
      cadence,
      periodKey,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, receiptPath);
  }
}

export async function adminSyncUserAccessInFirestore(params: {
  uid: string;
  employeeCode: string;
  displayLabel: string;
  department?: string;
  site?: string;
  jobRole: string;
  accessLevel: AccessLevel;
  scope: AccessScope;
  active: boolean;
  mustChangePassword: boolean;
  totpEnabled: boolean;
}): Promise<void> {
  if (!db || !auth?.currentUser) return;
  const targetPath = `users/${params.uid}`;
  try {
    const ref = doc(db, 'users', params.uid);
    const snap = await getDoc(ref);
    await setDoc(
      ref,
      {
        uid: params.uid,
        employeeCode: params.employeeCode,
        displayLabel: params.displayLabel,
        ...(params.department ? { department: params.department } : {}),
        ...(params.site ? { site: params.site } : {}),
        jobRole: params.jobRole,
        accessLevel: params.accessLevel,
        assignedSites: params.scope.assignedSites,
        assignedDepartments: params.scope.assignedDepartments,
        assignedProjects: params.scope.assignedProjects,
        assignedRegions: params.scope.assignedRegions,
        active: params.active,
        mustChangePassword: params.mustChangePassword,
        totpEnabled: params.totpEnabled,
        tokenVersion: 1,
        createdAt: snap.exists() ? snap.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );

    if (params.accessLevel === 'admin') {
      await setDoc(doc(db, 'admins', params.uid), {
        uid: params.uid,
        grantedBy: auth.currentUser.uid,
        createdAt: serverTimestamp(),
      });
    } else if (params.accessLevel === 'super_admin') {
      await setDoc(doc(db, 'super_admins', params.uid), {
        uid: params.uid,
        grantedBy: auth.currentUser.uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, targetPath);
  }
}

export async function writeAuditLogToFirestore(params: {
  accessLevel: AccessLevel;
  action: string;
  resourceType: string;
  scopeSummary: string;
  allowed: boolean;
}): Promise<void> {
  if (!db || !auth?.currentUser) return;
  const logsPath = 'audit_logs';
  try {
    const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await setDoc(doc(db, 'audit_logs', id), {
      id,
      actorUid: auth.currentUser.uid,
      actorAccessLevel: params.accessLevel,
      action: params.action,
      resourceType: params.resourceType,
      scopeSummary: params.scopeSummary.slice(0, 180),
      allowed: params.allowed,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, logsPath);
  }
}

export { collection, addDoc };
