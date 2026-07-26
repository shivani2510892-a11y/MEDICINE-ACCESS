/**
 * ============================================================
 *  MEDIGUIDE CARE — Firestore Seeder
 *  Run this ONCE to populate the database with sample data.
 *
 *  HOW TO USE:
 *  1. Open seed.html in your browser (served via http-server).
 *  2. Click "Seed Database".
 *  3. Once complete, open index.html — data will load from Firestore.
 *
 *  WARNING: Running seed() multiple times will add duplicate records.
 *  Check Firestore console before re-running.
 * ============================================================
 */

import { db } from "../firebase-config.js";
import {
  collection,
  addDoc,
  doc,
  setDoc,
  getDocs,
  query,
  limit
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ── Sample Medicines ──────────────────────────────────────────
const MEDICINES = [
  {
    medicineName:    "Metformin",
    rfidUid:         "8E:C4:D2:1A",
    bottleNumber:    "B-101",
    doseQuantity:    "1 tablet",
    currentQuantity: 45,
    maxQuantity:     60,
    expiryDate:      "2027-12-15",
    morning:         true,
    afternoon:       false,
    evening:         true,
    beforeAfterFood: "After Food",
    scheduledTime:   "09:00 AM"
  },
  {
    medicineName:    "Atorvastatin",
    rfidUid:         "5A:B3:C9:2F",
    bottleNumber:    "B-102",
    doseQuantity:    "1 tablet",
    currentQuantity: 18,
    maxQuantity:     30,
    expiryDate:      "2026-11-20",
    morning:         false,
    afternoon:       false,
    evening:         true,
    beforeAfterFood: "Before Food",
    scheduledTime:   "08:00 PM"
  },
  {
    medicineName:    "Lisinopril",
    rfidUid:         "3F:E7:D1:8B",
    bottleNumber:    "B-103",
    doseQuantity:    "0.5 tablet",
    currentQuantity: 58,
    maxQuantity:     60,
    expiryDate:      "2027-03-10",
    morning:         true,
    afternoon:       false,
    evening:         false,
    beforeAfterFood: "Before Food",
    scheduledTime:   "08:30 AM"
  },
  {
    medicineName:    "Calcium Carbonate",
    rfidUid:         "2C:A8:B9:4D",
    bottleNumber:    "B-104",
    doseQuantity:    "2 tablets",
    currentQuantity: 120,
    maxQuantity:     120,
    expiryDate:      "2028-01-05",
    morning:         true,
    afternoon:       true,
    evening:         true,
    beforeAfterFood: "After Food",
    scheduledTime:   "09:00 AM"
  },
  {
    medicineName:    "Vitamin D3",
    rfidUid:         "7D:5E:9A:6F",
    bottleNumber:    "B-105",
    doseQuantity:    "1 capsule",
    currentQuantity: 8,
    maxQuantity:     30,
    expiryDate:      "2027-09-30",
    morning:         true,
    afternoon:       false,
    evening:         false,
    beforeAfterFood: "After Food",
    scheduledTime:   "09:00 AM"
  },
  {
    medicineName:    "Aspirin (Low Dose)",
    rfidUid:         "1B:9C:D4:E5",
    bottleNumber:    "B-106",
    doseQuantity:    "1 tablet",
    currentQuantity: 30,
    maxQuantity:     60,
    expiryDate:      "2026-08-14",
    morning:         false,
    afternoon:       true,
    evening:         false,
    beforeAfterFood: "After Food",
    scheduledTime:   "01:00 PM"
  }
];

// ── Device Status ─────────────────────────────────────────────
const DEVICE = {
  patientName:       "Meenakshi Patti",
  batteryPercentage: 82,
  deviceStatus:      "Online",
  lastSync:          "Today 10:32 AM",
  wifiStatus:        "Connected (Home_WiFi)",
  firmwareVersion:   "v1.4.2-stable"
};

// ── History Records ───────────────────────────────────────────
function buildHistory(medicineIds) {
  const records = [];
  const today   = new Date();

  const days = [
    { offset: 0,  m: "Taken",  a: "Taken",  e: "Missed" },
    { offset: 1,  m: "Taken",  a: "Taken",  e: "Taken"  },
    { offset: 2,  m: "Taken",  a: "Taken",  e: "Taken"  },
    { offset: 3,  m: "Missed", a: "Taken",  e: "Taken"  },
    { offset: 4,  m: "Taken",  a: "Taken",  e: "Taken"  },
    { offset: 5,  m: "Taken",  a: "Missed", e: "Taken"  },
    { offset: 6,  m: "Taken",  a: "Taken",  e: "Taken"  },
    { offset: 7,  m: "Taken",  a: "Taken",  e: "Taken"  },
    { offset: 8,  m: "Taken",  a: "Taken",  e: "Missed" },
    { offset: 9,  m: "Taken",  a: "Taken",  e: "Taken"  },
    { offset: 10, m: "Missed", a: "Missed", e: "Missed" },
    { offset: 11, m: "Taken",  a: "Taken",  e: "Taken"  },
    { offset: 12, m: "Taken",  a: "Taken",  e: "Taken"  },
    { offset: 13, m: "Taken",  a: "Taken",  e: "Taken"  },
  ];

  const sessionTimes = {
    Morning:   "09:05 AM",
    Afternoon: "01:10 PM",
    Evening:   "08:15 PM"
  };

  days.forEach(day => {
    const d = new Date(today);
    d.setDate(d.getDate() - day.offset);
    const dateStr = d.toISOString().split("T")[0];

    const sessionMap = {
      Morning:   day.m,
      Afternoon: day.a,
      Evening:   day.e
    };

    // Build records per session, per medicine
    MEDICINES.forEach((med, idx) => {
      const medId   = medicineIds[idx];
      const sessions = [];
      if (med.morning)   sessions.push("Morning");
      if (med.afternoon) sessions.push("Afternoon");
      if (med.evening)   sessions.push("Evening");

      sessions.forEach(session => {
        const status = sessionMap[session];
        records.push({
          medicineId:   medId,
          medicineName: med.medicineName,
          date:         dateStr,
          session:      session,
          status:       status,
          timeTaken:    status === "Taken" ? sessionTimes[session] : ""
        });
      });
    });
  });

  return records;
}

// ── Main Seeder Function ─────────────────────────────────────
export async function seedDatabase() {
  // Guard: check if medicines already exist
  const existing = await getDocs(query(collection(db, "medicines"), limit(1)));
  if (!existing.empty) {
    return { success: false, message: "Database already seeded. Clear Firestore first to re-seed." };
  }

  // 1. Seed Device Status
  await setDoc(doc(db, "deviceStatus", "device1"), DEVICE);

  // 2. Seed Medicines — capture generated IDs
  const medicineIds = [];
  for (const med of MEDICINES) {
    const ref = await addDoc(collection(db, "medicines"), med);
    medicineIds.push(ref.id);
  }

  // 3. Seed History using real medicine IDs
  const historyRecords = buildHistory(medicineIds);
  for (const record of historyRecords) {
    await addDoc(collection(db, "history"), record);
  }

  return {
    success: true,
    message: `Seeded: 1 device, ${MEDICINES.length} medicines, ${historyRecords.length} history records.`
  };
}
