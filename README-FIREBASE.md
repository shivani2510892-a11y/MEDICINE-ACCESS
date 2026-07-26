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
