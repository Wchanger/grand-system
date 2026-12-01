/* =============================================================================
 *  Cloud sync — Google sign-in (Firebase Auth) + per-user progress (Firestore)
 *
 *  Enabled only when the VITE_FIREBASE_* variables are set at build time.
 *  The Firebase SDK is loaded lazily, so offline users never download it.
 *
 *  Security model (see firestore.rules):
 *    - each user can read/write ONLY their own document users/{uid}
 *    - only Google sign-in is accepted, writes are shape- and size-checked
 *    - the web config below is public by design; access is enforced by the
 *      rules and by Firebase Auth's authorized-domains list
 * ========================================================================== */

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const cloudConfigured = Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);

export interface CloudUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
}

export interface CloudDoc {
  stateJson: string;
  clientUpdatedAt: number;
}

type Sdk = Awaited<ReturnType<typeof loadSdk>>;
let sdkPromise: Promise<Sdk> | null = null;

async function loadSdk() {
  const [appMod, authMod, fsMod] = await Promise.all([import("firebase/app"), import("firebase/auth"), import("firebase/firestore")]);
  const app = appMod.initializeApp(config as Required<typeof config>);
  const auth = authMod.getAuth(app);
  await authMod.setPersistence(auth, authMod.browserLocalPersistence);
  const db = fsMod.getFirestore(app);
  return { authMod, fsMod, auth, db };
}

function sdk(): Promise<Sdk> {
  if (!cloudConfigured) return Promise.reject(new Error("Cloud sync is not configured"));
  sdkPromise ??= loadSdk();
  return sdkPromise;
}

const toUser = (u: { uid: string; displayName: string | null; email: string | null; photoURL: string | null }): CloudUser => ({
  uid: u.uid,
  displayName: u.displayName ?? "",
  email: u.email ?? "",
  photoURL: u.photoURL ?? "",
});

/** Subscribe to sign-in state. Returns an unsubscribe function. */
export function onCloudUser(cb: (u: CloudUser | null) => void): () => void {
  if (!cloudConfigured) return () => undefined;
  let unsub: (() => void) | null = null;
  let cancelled = false;
  sdk()
    .then(({ authMod, auth }) => {
      if (cancelled) return;
      // Finish a redirect sign-in if one was started (popup-blocked fallback).
      authMod.getRedirectResult(auth).catch(() => undefined);
      unsub = authMod.onAuthStateChanged(auth, (u) => cb(u ? toUser(u) : null));
    })
    .catch(() => cb(null));
  return () => {
    cancelled = true;
    unsub?.();
  };
}

export async function signInWithGoogle(): Promise<CloudUser | null> {
  const { authMod, auth } = await sdk();
  const provider = new authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    const res = await authMod.signInWithPopup(auth, provider);
    return toUser(res.user);
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
      await authMod.signInWithRedirect(auth, provider);
      return null; // page navigates away
    }
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return null;
    throw e;
  }
}

export async function signOutCloud(): Promise<void> {
  const { authMod, auth } = await sdk();
  await authMod.signOut(auth);
}

export async function loadCloudState(uid: string): Promise<CloudDoc | null> {
  const { fsMod, db } = await sdk();
  const snap = await fsMod.getDoc(fsMod.doc(db, "users", uid));
  if (!snap.exists()) return null;
  const d = snap.data() as Partial<CloudDoc>;
  if (typeof d.stateJson !== "string") return null;
  return { stateJson: d.stateJson, clientUpdatedAt: typeof d.clientUpdatedAt === "number" ? d.clientUpdatedAt : 0 };
}

export async function saveCloudState(uid: string, stateJson: string, clientUpdatedAt: number): Promise<void> {
  if (stateJson.length >= 900_000) throw new Error("Progress is too large to sync");
  const { fsMod, db } = await sdk();
  await fsMod.setDoc(fsMod.doc(db, "users", uid), {
    stateJson,
    clientUpdatedAt: Math.floor(clientUpdatedAt),
    schema: 1,
    updatedAt: fsMod.serverTimestamp(),
  });
}

export async function deleteCloudState(uid: string): Promise<void> {
  const { fsMod, db } = await sdk();
  await fsMod.deleteDoc(fsMod.doc(db, "users", uid));
}
