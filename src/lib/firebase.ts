import { initializeApp, getApps, getApp, FirebaseApp } from "firebase/app";
import { getFirestore, Firestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator } from "firebase/firestore";
import { getAuth, Auth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword } from "firebase/auth";
import { getStorage, FirebaseStorage } from "firebase/storage";

// Helper to strip quotes/spaces if they were accidentally added in .env.local
const sanitize = (val: string | undefined) => {
  if (!val || val === 'undefined' || val === 'null' || val.includes('your-actual-api-key')) {
    return undefined;
  }
  return val.replace(/['",;]+/g, '').trim();
};

const firebaseConfig = {
  apiKey: sanitize(process.env.NEXT_PUBLIC_FIREBASE_API_KEY),
  authDomain: sanitize(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN),
  projectId: sanitize(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID),
  storageBucket: sanitize(process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: sanitize(process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID),
  appId: sanitize(process.env.NEXT_PUBLIC_FIREBASE_APP_ID)
};

// Debugging: Check if config is loaded. 
const isConfigValid = !!firebaseConfig.apiKey;

let app: FirebaseApp;
let db: Firestore;
let auth: Auth;
let storage: FirebaseStorage;

if (typeof window !== "undefined") {
  if (!isConfigValid) {
    const missing = Object.entries(firebaseConfig)
      .filter(([_, v]) => !v)
      .map(([k]) => k);
    console.error(`CRITICAL: Firebase config missing fields: ${missing.join(', ')}. Check .env.local and RESTART your server.`);
  }

  try {
    const existingApps = getApps();
    app = existingApps.length > 0 ? getApp() : initializeApp(firebaseConfig);
    // initializeFirestore throws on hot-reload if the app was already initialized;
    // use getFirestore to retrieve the existing instance in that case.
    db = existingApps.length === 0
      ? initializeFirestore(app, {
          ignoreUndefinedProperties: true,
          localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
        })
      : getFirestore(app);
    auth = getAuth(app);
    storage = getStorage(app);

    // Local development only: NEXT_PUBLIC_USE_EMULATORS=1 points the app at the
    // Firestore (8089) and Auth (9099) emulators, and exposes a test sign-in
    // helper for automated screenshots. Never active in production builds.
    if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_USE_EMULATORS === '1' && existingApps.length === 0) {
      connectFirestoreEmulator(db, '127.0.0.1', 8089);
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      (window as unknown as { __dvEmulator: unknown }).__dvEmulator = {
        signIn: async (email: string, password: string) => {
          try { await signInWithEmailAndPassword(auth, email, password); }
          catch { await createUserWithEmailAndPassword(auth, email, password); }
        },
      };
    }
  } catch (err) {
    console.error("Firebase Initialization Error:", err);
    // Prevent immediate crash of the AuthProvider
    app = {} as FirebaseApp;
    db = {} as Firestore;
    auth = {} as Auth;
    storage = {} as FirebaseStorage;
  }
}

export { db, auth, storage };