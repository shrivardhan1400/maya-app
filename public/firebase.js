/* ==========================================================================
   AR/VR MAYA CLUB — FIREBASE SINGLETON INITIALIZATION (SDK 13.5.1)
   Uses official modular ES imports from gstatic CDN (zero build step).
   Initializes Firebase exactly once and degrades gracefully when unconfigured.
   ========================================================================== */

import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  getAuth,
  browserLocalPersistence,
  setPersistence
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  getFirestore,
  connectFirestoreEmulator
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js';

export const FIREBASE_SDK_VERSION = '13.5.1';
export const CONFIGURED = isFirebaseConfigured();

let app = null;
let auth = null;
let db = null;
let initError = null;

// Optional local emulator toggle via ?useEmulator=true on localhost only
const USE_EMULATOR =
  typeof window !== 'undefined' &&
  ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
  new URLSearchParams(window.location.search).get('useEmulator') === 'true';

if (CONFIGURED || USE_EMULATOR) {
  try {
    const activeConfig = CONFIGURED
      ? firebaseConfig
      : { ...firebaseConfig, apiKey: 'demo-emulator-key', messagingSenderId: '000000000000', appId: '1:000000000000:web:emulator' };

    app = getApps().length ? getApp() : initializeApp(activeConfig);
    auth = getAuth(app);
    db = getFirestore(app);

    if (USE_EMULATOR) {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      connectFirestoreEmulator(db, '127.0.0.1', 8080);
    }

    setPersistence(auth, browserLocalPersistence).catch(() => {
      // Non-fatal in private browsing modes that restrict localStorage
    });
  } catch (err) {
    initError = err;
  }
}

export { app, auth, db, initError, USE_EMULATOR };

/**
 * Normalize a College Roll Number / Student ID:
 * Trims surrounding whitespace and uppercases letters while preserving
 * leading zeros and punctuation (e.g. "0024-cs-01" -> "0024-CS-01").
 */
export function normalizeStudentId(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase();
}

/**
 * Validate normalized Student ID format before submitting to Firestore.
 */
export function isValidStudentId(normalized) {
  return (
    typeof normalized === 'string' &&
    normalized.length >= 3 &&
    normalized.length <= 40 &&
    !/[\s/a-z]/.test(normalized)
  );
}

/**
 * Escape untrusted text before inserting into HTML templates.
 */
export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Safe URL check for external links (prevents javascript: XSS URIs).
 */
export function safeExternalUrl(url) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

/**
 * Format Firestore Timestamp or JS Date cleanly.
 */
export function formatTimestamp(ts) {
  if (!ts) return 'Just now';
  try {
    const date = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '—';
  }
}

/**
 * Human-friendly Firebase Auth & Firestore error messages.
 */
export function friendlyFirebaseError(err) {
  const code = err?.code || '';
  const map = {
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/user-disabled': 'This account has been disabled. Contact a club coordinator.',
    'auth/user-not-found': 'No account found with that email.',
    'auth/wrong-password': 'Incorrect password. Please try again.',
    'auth/invalid-credential': 'Incorrect email or password.',
    'auth/email-already-in-use': 'An account already exists with this email. Sign in instead.',
    'auth/weak-password': 'Password must be at least 6 characters long.',
    'auth/popup-closed-by-user': 'Sign-in popup was closed before completing.',
    'auth/cancelled-popup-request': 'Sign-in popup was cancelled.',
    'auth/popup-blocked': 'Browser blocked the sign-in popup. Allow popups and try again.',
    'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
    'auth/network-request-failed': 'Network error. Check your connection and try again.',
    'auth/requires-recent-login': 'Please sign out and sign back in to complete this action.',
    'permission-denied': 'Permission denied. Make sure you are signed in with the required verification or club access.',
    'unavailable': 'Database temporarily unavailable. Please try again shortly.'
  };
  return map[code] || err?.message || 'An unexpected error occurred. Please try again.';
}

export const CLUB_OPTIONS = {
  departments: [
    'CSE',
    'CSE (AI & ML)',
    'CSE (Data Science)',
    'IT',
    'ECE',
    'EEE',
    'Mechanical',
    'Civil',
    'Other'
  ],
  academicYears: ['1st Year', '2nd Year', '3rd Year', '4th Year'],
  interests: [
    'AR / MR Development',
    'Virtual Reality & Unity',
    'Unreal Engine 5',
    'Blender & 3D Design',
    'Completely New — Ready to Learn'
  ],
  localImages: [
    { label: 'VR World — Obsidian Monoliths', value: 'assets/vr-world-1.jpg' },
    { label: 'AR/MR — Holographic Terrain', value: 'assets/ar-environment.jpg' },
    { label: '3D — Chrome Fluid Pavilion', value: 'assets/vr-world-2.jpg' },
    { label: 'Hardware — Meta Quest 3', value: 'assets/hero-quest3.jpg' },
    { label: 'Hardware — Meta Quest 3S', value: 'assets/quest-3s.jpg' },
    { label: 'Hardware — Touch Plus Controllers', value: 'assets/vr-controllers.jpg' }
  ]
};
