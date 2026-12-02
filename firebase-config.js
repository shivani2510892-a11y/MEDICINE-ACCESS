/**
 * ============================================================
 *  MEDIGUIDE CARE — Firebase Configuration
 * ============================================================
 *
 *  HOW TO SET UP:
 *  1. Go to https://console.firebase.google.com/
 *  2. Create a new project (or open an existing one).
 *  3. Click "Add App" → choose Web (</>).
 *  4. Register the app and copy the firebaseConfig object below.
 *  5. In the Firebase console → Firestore Database → Create database.
 *  6. Set Security Rules to "test mode" during development:
 *       allow read, write: if true;
 *  7. Replace the placeholder values below with your real config.
 *
 *  FUTURE ESP32 INTEGRATION:
 *  The ESP32 wearable can write directly to Firestore via:
 *    POST https://firestore.googleapis.com/v1/projects/{PROJECT_ID}/databases/(default)/documents/history
 *  Use the same projectId and an API key restricted to your domain.
 *
 * ============================================================
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ─── REPLACE THESE VALUES WITH YOUR FIREBASE PROJECT CONFIG ───
export const firebaseConfig = {
  apiKey:            "YOUR_API_KEY",
  authDomain:        "YOUR_PROJECT_ID.firebaseapp.com",
  projectId:         "YOUR_PROJECT_ID",
  storageBucket:     "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId:             "YOUR_APP_ID"
};
// ──────────────────────────────────────────────────────────────

/** False until the placeholder values above are replaced. Cloud sync stays off until then. */
export const isConfigured = !String(firebaseConfig.apiKey).startsWith("YOUR_");

const app = initializeApp(firebaseConfig);

/**
 * Shared Firestore database instance.
 * Import `db` in any API module to run queries.
 */
export const db = getFirestore(app);
