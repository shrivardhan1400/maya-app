
/* ==========================================================================
   AR/VR MAYA CLUB — FIREBASE WEB CONFIGURATION

   Firebase Console:
   Project settings -> Your apps -> Web app -> Config

   This is public browser configuration.
   NEVER put service-account JSON, Admin SDK private keys,
   or Gemini API keys in this file.
   ========================================================================== */

export const firebaseConfig = {
  apiKey: "AIzaSyA3xTQD8tqJazAty8d3MhzogvcwgKFmo4Y",
  authDomain: "arvr-maya-club.firebaseapp.com",
  projectId: "arvr-maya-club",
  storageBucket: "arvr-maya-club.firebasestorage.app",
  messagingSenderId: "619616358662",
  appId: "1:619616358662:web:7f8650559d1f93aaffce87"
};

export function isFirebaseConfigured() {
  const values = [
    firebaseConfig.apiKey,
    firebaseConfig.authDomain,
    firebaseConfig.projectId,
    firebaseConfig.messagingSenderId,
    firebaseConfig.appId
  ];

  return values.every(
    (value) =>
      typeof value === "string" &&
      value.trim().length > 0 &&
      !value.includes("REPLACE_WITH_")
  );
}
