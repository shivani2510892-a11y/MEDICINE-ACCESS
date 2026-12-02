# MediGuide Care — Firebase Setup Guide

## Project Architecture

```
Frontend (index.html)
        ↓  ES Module imports
js/api/deviceApi.js     →  Firestore: deviceStatus collection
js/api/medicineApi.js   →  Firestore: medicines collection
js/api/historyApi.js    →  Firestore: history collection
        ↓
firebase-config.js      →  Firebase App + Firestore init
        ↓
Cloud Firestore (Google Firebase)
        ↑
Future: ESP32 wearable writes via Firestore REST API
```

---

## Step 1 — Create Firebase Project

1. Go to [https://console.firebase.google.com/](https://console.firebase.google.com/)
2. Click **"Add project"** → name it (e.g. `mediguide-care`)
3. Disable Google Analytics (optional) → click **Create project**

---

## Step 2 — Enable Cloud Firestore

1. In left sidebar click **Build → Firestore Database**
2. Click **Create database**
3. Choose **Start in test mode** (for development)
4. Select a region (choose nearest) → click **Enable**

---

## Step 3 — Register a Web App

1. Go to **Project Overview** → click **</>** (Web app icon)
2. Register app name (e.g. `MediGuide Web`) → click **Register app**
3. Copy the `firebaseConfig` object shown

---

## Step 4 — Add Config to the Project

Open `firebase-config.js` and replace the placeholder values:

```js
const firebaseConfig = {
  apiKey:            "AIzaSy...",           // ← paste your values
  authDomain:        "your-id.firebaseapp.com",
  projectId:         "your-id",
  storageBucket:     "your-id.appspot.com",
  messagingSenderId: "123456789",
  appId:             "1:123:web:abc..."
};
```

---

## Step 5 — Seed the Database

1. Start a local HTTP server from the project folder:
   ```bash
   python -m http.server 8000
   ```
2. Open [http://localhost:8000/seed.html](http://localhost:8000/seed.html)
3. Click **"Seed Database"** — this populates:
   - 1 device status document
   - 6 medicine records
   - ~100 history records (14 days)

> ⚠️ Only run the seeder **once**. Running it again will add duplicate records.

---

## Step 6 — Open the Application

Open [http://localhost:8000](http://localhost:8000) in your browser.

---

## Firestore Collections

| Collection | Document Fields |
|---|---|
| `deviceStatus` | patientName, batteryPercentage, deviceStatus, lastSync, wifiStatus, firmwareVersion |
| `medicines` | medicineName, rfidUid, bottleNumber, doseQuantity, currentQuantity, maxQuantity, expiryDate, morning, afternoon, evening, beforeAfterFood, scheduledTime |
| `history` | medicineId, medicineName, date, session, status, timeTaken |

---

## REST API Equivalent (for ESP32 Integration)

The ESP32 wearable can write history records using the Firestore REST API:

```
POST https://firestore.googleapis.com/v1/projects/{PROJECT_ID}/databases/(default)/documents/history
Authorization: Bearer {ID_TOKEN}
Content-Type: application/json

{
  "fields": {
    "medicineId":   { "stringValue": "FIRESTORE_DOC_ID" },
    "medicineName": { "stringValue": "Metformin" },
    "date":         { "stringValue": "2026-07-07" },
    "session":      { "stringValue": "Morning" },
    "status":       { "stringValue": "Taken" },
    "timeTaken":    { "stringValue": "09:05 AM" }
  }
}
```

It can also **update device battery** via:
```
PATCH https://firestore.googleapis.com/v1/projects/{PROJECT_ID}/databases/(default)/documents/deviceStatus/device1
```

---

## Patient ↔ Caretaker Phone Sync

The patient screen (`patient.html`) and caretaker dashboard (`caretaker.html`) sync through
Firestore once **both** of these are true:

1. `firebase-config.js` has your real project keys (Steps 1–4 above). Until then the
   caretaker's "Connect Patient's Phone" card says *Firebase is not set up yet*, and each
   phone keeps working on its own.
2. Both phones use the same **care code**.

### Linking the two phones

1. On the caretaker's phone: log in → **Connect Phone** in the menu → **Create new code**.
2. Press **Copy patient link** and send it to yourself (WhatsApp, SMS…).
3. Open that link **once** on the grandparent's phone and tap **I take medicines**.
   A cloud icon next to the clock turns green when it is connected.

A second caretaker can join by typing the same code into the card and pressing **Connect**.

### What syncs

| Firestore path | Contents |
|---|---|
| `households/{code}` | `profile`: patient name, alarm repeat, missed-alert delay, voice. **The caretaker PIN is never uploaded.** |
| `households/{code}/medicines/{id}` | One document per medicine schedule entry, including today's status |
| `households/{code}/alerts/{id}` | Taken / missed / wrong-medicine / reminder alerts for the caretaker |
| `households/{code}/history/{id}` | Dose log |

Each phone keeps a local copy in the browser, so the app still works offline and catches up
when the connection returns. When a phone joins a household that already has medicines,
the cloud copy replaces that phone's local list.

### Security rules for this stage

The care code is the only thing protecting a household, so treat it like a password. Use rules
that at least close everything outside `households`:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /households/{code} {
      allow get, write: if code.size() >= 8;
      match /{collection}/{docId} {
        allow read, write: if collection in ['medicines', 'alerts', 'history'];
      }
    }
  }
}
```

This is fine for a pilot, not for real patient data. Before that, add Firebase Authentication
and keep a list of member user IDs on each household, then check `request.auth.uid` against it.

### Testing sync without Firebase

`node --test test/sync.test.js` runs the real app scripts as two separate "phones" connected
through an in-memory stand-in for Firestore.

---

## Firestore Security Rules (Production)

When moving to production, replace test mode rules with:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /deviceStatus/{doc}  { allow read, write: if request.auth != null; }
    match /medicines/{doc}     { allow read, write: if request.auth != null; }
    match /history/{doc}       { allow read, write: if request.auth != null; }
  }
}
```
