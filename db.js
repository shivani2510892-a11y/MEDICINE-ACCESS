const path = require('path');

const dbPath = path.join(__dirname, 'mediguide.db');

let db;

try {
  const Database = require('better-sqlite3');
  db = new Database(dbPath);
} catch (error) {
  console.warn('better-sqlite3 unavailable, using Node SQLite fallback:', error.message);
  const { DatabaseSync } = require('node:sqlite');
  db = new DatabaseSync(dbPath);
}

db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      device_id TEXT UNIQUE NOT NULL,
      emergency_contact TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS medicines (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      rfid_uid TEXT NOT NULL,
      bottle_number TEXT,
      expiry_date TEXT,
      current_quantity INTEGER DEFAULT 0,
      max_quantity INTEGER DEFAULT 0,
      dose_quantity TEXT,
      morning INTEGER DEFAULT 0,
      noon INTEGER DEFAULT 0,
      night INTEGER DEFAULT 0,
      food_timing TEXT,
      active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS doses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      medicine_id TEXT,
      slot TEXT NOT NULL,
      status TEXT NOT NULL,
      rfid_uid TEXT,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (medicine_id) REFERENCES medicines(id)
  );

  CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      text TEXT NOT NULL,
      type TEXT DEFAULT 'primary',
      read INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS sos_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      acknowledged INTEGER DEFAULT 0,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS device_status (
      device_id TEXT PRIMARY KEY,
      battery INTEGER DEFAULT 100,
      wifi_signal TEXT DEFAULT 'unknown',
      last_seen DATETIME DEFAULT CURRENT_TIMESTAMP,
      firmware_version TEXT DEFAULT '2.1.0'
  );

  CREATE TABLE IF NOT EXISTS device_config (
      device_id TEXT PRIMARY KEY,
      volume INTEGER DEFAULT 100,
      audible_alerts INTEGER DEFAULT 1,
      language TEXT DEFAULT 'ta',
      reminder_repeat_min INTEGER DEFAULT 10,
      grace_period_min INTEGER DEFAULT 30,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

function seedDefaultData() {
  const defaultDeviceId = 'ESP32_MEENAKSHI_01';
  const user = db.prepare('SELECT id FROM users WHERE device_id = ?').get(defaultDeviceId);

  if (!user) {
    db.prepare(`
      INSERT INTO users (name, device_id, emergency_contact)
      VALUES (?, ?, ?)
    `).run('Meenakshi Patti', defaultDeviceId, '+91 94422 32621');
  }

  const existingMedicines = db.prepare('SELECT id FROM medicines').all();
  if (existingMedicines.length === 0) {
    const userId = db.prepare('SELECT id FROM users WHERE device_id = ?').get(defaultDeviceId).id;
    const medicines = [
      { id: 'med-metformin', name: 'Metformin', rfid_uid: '04:8f:ed:5e:be:2a:81', bottle_number: 'B-101', expiry_date: '2027-12-15', current_quantity: 45, max_quantity: 60, dose_quantity: '1 tablet', morning: 1, noon: 0, night: 1, food_timing: 'After Food' },
      { id: 'med-amlodipine', name: 'Amlodipine', rfid_uid: '04:ec:cd:5e:be:2a:81', bottle_number: 'B-102', expiry_date: '2027-03-10', current_quantity: 30, max_quantity: 30, dose_quantity: '1 tablet', morning: 1, noon: 0, night: 0, food_timing: 'After Food' },
      { id: 'med-calcium', name: 'Calcium', rfid_uid: '04:18:f7:5e:be:2a:81', bottle_number: 'B-103', expiry_date: '2028-01-05', current_quantity: 120, max_quantity: 120, dose_quantity: '2 tablets', morning: 1, noon: 1, night: 1, food_timing: 'After Food' },
      { id: 'med-vitamin-d', name: 'Vitamin D', rfid_uid: '04:64:df:5e:be:2a:81', bottle_number: 'B-104', expiry_date: '2027-09-30', current_quantity: 8, max_quantity: 30, dose_quantity: '1 capsule', morning: 1, noon: 0, night: 0, food_timing: 'After Food' },
      { id: 'med-aspirin', name: 'Aspirin', rfid_uid: '04:eb:d8:5e:be:2a:81', bottle_number: 'B-105', expiry_date: '2026-08-14', current_quantity: 30, max_quantity: 60, dose_quantity: '1 tablet', morning: 0, noon: 0, night: 1, food_timing: 'After Food' }
    ];

    const insert = db.prepare(`
      INSERT INTO medicines (id, user_id, name, rfid_uid, bottle_number, expiry_date, current_quantity, max_quantity, dose_quantity, morning, noon, night, food_timing)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    medicines.forEach((med) => {
      insert.run(med.id, userId, med.name, med.rfid_uid, med.bottle_number, med.expiry_date, med.current_quantity, med.max_quantity, med.dose_quantity, med.morning, med.noon, med.night, med.food_timing);
    });
  }

  db.prepare(`
    INSERT OR REPLACE INTO device_status (device_id, battery, wifi_signal, firmware_version)
    VALUES (?, ?, ?, ?)
  `).run(defaultDeviceId, 82, 'strong', '2.1.0');

  db.prepare(`
    INSERT OR REPLACE INTO device_config (device_id, volume, audible_alerts, language, reminder_repeat_min, grace_period_min)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(defaultDeviceId, 100, 1, 'ta', 10, 30);
}

seedDefaultData();

module.exports = db;
