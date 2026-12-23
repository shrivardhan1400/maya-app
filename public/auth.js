/* ==========================================================================
   AR/VR MAYA CLUB — AUTHENTICATION & SESSION MODULE
   - Google Sign-In (safe popup + account-linking conflict handling)
   - Email/Password Sign-Up, Sign-In, Password Reset, Email Verification
   - Persistent session state & clean logout state clearing
   - Safe user profile sync (users/{uid}) without privileged fields
   - Admin role lookup strictly for UI display (rules enforce authority)
   ========================================================================== */

import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
  onAuthStateChanged,
  reload,
  linkWithCredential
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { auth, db, CONFIGURED, USE_EMULATOR, friendlyFirebaseError } from './firebase.js';

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let currentUser = null;
let currentProfile = null;
let currentAdminActive = false;
let pendingLinkCredential = null;
let pendingLinkEmail = null;
const listeners = new Set();

export function getAuthState() {
  return {
    configured: CONFIGURED || USE_EMULATOR,
    user: currentUser,
    profile: currentProfile,
    isAdmin: currentAdminActive,
    pendingLinkEmail
  };
}

export function subscribeAuth(cb) {
  listeners.add(cb);
  cb(getAuthState());
  return () => listeners.delete(cb);
}

function notify() {
  const snapshot = getAuthState();
  listeners.forEach((cb) => {
    try { cb(snapshot); } catch { /* ignore subscriber errors */ }
  });
}

function ensureConfigured() {
  if (!auth || !db) {
    throw new Error('Firebase is not configured yet. Add your Web App config to public/firebase-config.js.');
  }
}

async function checkAdminStatus(uid) {
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    if (!snap.exists()) return false;
    const data = snap.data();
    return data.active === true && data.role === 'admin';
  } catch {
    return false;
  }
}

async function syncUserProfile(user, fallbackName = '') {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    const displayName = (user.displayName || fallbackName || user.email?.split('@')[0] || 'Student').slice(0, 100);
    const payload = {
      uid: user.uid,
      displayName,
      email: user.email || '',
      photoURL: user.photoURL || null,
      department: null,
      academicYear: null,
      primaryInterest: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    await setDoc(ref, payload);
    const fresh = await getDoc(ref);
    return fresh.exists() ? fresh.data() : payload;
  }
  return snap.data();
}

export async function updateOwnProfile(fields) {
  ensureConfigured();
  if (!currentUser) throw new Error('Please sign in first.');
  const ref = doc(db, 'users', currentUser.uid);
  const payload = {
    displayName: String(fields.displayName || '').trim().slice(0, 100),
    department: fields.department || null,
    academicYear: fields.academicYear || null,
    primaryInterest: fields.primaryInterest || null,
    photoURL: currentUser.photoURL || null,
    updatedAt: serverTimestamp()
  };
  await updateDoc(ref, payload);
  if (payload.displayName && payload.displayName !== currentUser.displayName) {
    await updateProfile(currentUser, { displayName: payload.displayName }).catch(() => {});
  }
  currentProfile = (await getDoc(ref)).data();
  notify();
  return currentProfile;
}

/**
 * Google Sign-In with safe account-linking conflict handling.
 * Never auto-links purely by email — asks user to verify ownership first.
 */
export async function signInWithGoogle() {
  ensureConfigured();
  try {
    const result = await signInWithPopup(auth, googleProvider);
    // If the user previously started a safe account link via password sign-in
    if (pendingLinkCredential && result.user) {
      await linkWithCredential(result.user, pendingLinkCredential);
      pendingLinkCredential = null;
      pendingLinkEmail = null;
    }
    return result.user;
  } catch (err) {
    if (err?.code === 'auth/account-exists-with-different-credential') {
      const cred = GoogleAuthProvider.credentialFromError(err);
      pendingLinkCredential = cred || null;
      pendingLinkEmail = err?.customData?.email || '';
      notify();
      const linkErr = new Error(
        `An account already exists for ${pendingLinkEmail || 'this email'} using Email/Password. Sign in with your password below to safely link Google.`
      );
      linkErr.code = 'maya/link-required';
      throw linkErr;
    }
    throw new Error(friendlyFirebaseError(err));
  }
}

export async function registerWithEmail(fullName, email, password) {
  ensureConfigured();
  const cleanName = String(fullName || '').trim();
  const cleanEmail = String(email || '').trim();
  if (!cleanName || cleanName.length < 2) throw new Error('Please enter your full name.');
  if (!cleanEmail) throw new Error('Please enter your email address.');
  if (!password || password.length < 6) throw new Error('Password must be at least 6 characters.');

  try {
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    await updateProfile(cred.user, { displayName: cleanName });
    await sendEmailVerification(cred.user);
    currentProfile = await syncUserProfile(cred.user, cleanName);
    notify();
    return cred.user;
  } catch (err) {
    throw new Error(friendlyFirebaseError(err));
  }
}

export async function loginWithEmail(email, password) {
  ensureConfigured();
  try {
    const cred = await signInWithEmailAndPassword(auth, String(email || '').trim(), password);
    // Complete safe deferred account link only after password proof of ownership
    if (
      pendingLinkCredential &&
      pendingLinkEmail &&
      cred.user.email?.toLowerCase() === pendingLinkEmail.toLowerCase()
    ) {
      try {
        await linkWithCredential(cred.user, pendingLinkCredential);
      } finally {
        pendingLinkCredential = null;
        pendingLinkEmail = null;
      }
      return { user: cred.user, linkedGoogle: true };
    }
    return { user: cred.user, linkedGoogle: false };
  } catch (err) {
    throw new Error(friendlyFirebaseError(err));
  }
}

export function clearPendingLink() {
  pendingLinkCredential = null;
  pendingLinkEmail = null;
  notify();
}

export async function resetPassword(email) {
  ensureConfigured();
  const cleanEmail = String(email || '').trim();
  if (!cleanEmail) throw new Error('Enter your email address above first.');
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (err) {
    throw new Error(friendlyFirebaseError(err));
  }
}

export async function resendVerificationEmail() {
  ensureConfigured();
  if (!auth.currentUser) throw new Error('Please sign in first.');
  try {
    await sendEmailVerification(auth.currentUser);
  } catch (err) {
    throw new Error(friendlyFirebaseError(err));
  }
}

export async function refreshAuthUser() {
  ensureConfigured();
  if (!auth.currentUser) return null;
  await reload(auth.currentUser);
  await auth.currentUser.getIdToken(true);
  currentUser = auth.currentUser;
  currentAdminActive = await checkAdminStatus(currentUser.uid);
  notify();
  return currentUser;
}

export async function signOutUser() {
  if (!auth) return;
  pendingLinkCredential = null;
  pendingLinkEmail = null;
  await signOut(auth);
  // Private state cleared immediately
  currentUser = null;
  currentProfile = null;
  currentAdminActive = false;
  notify();
}

/* Boot persistent auth listener once */
export function initAuth() {
  if (!auth || !db) {
    notify();
    return;
  }

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      currentUser = null;
      currentProfile = null;
      currentAdminActive = false;
      notify();
      return;
    }

    currentUser = user;
    try {
      const [profile, isAdmin] = await Promise.all([
        syncUserProfile(user),
        checkAdminStatus(user.uid)
      ]);
      // Guard against stale async result if user signed out mid-flight
      if (auth.currentUser?.uid !== user.uid) return;
      currentProfile = profile;
      currentAdminActive = isAdmin;
    } catch {
      currentAdminActive = false;
    }
    notify();
  });
}
