const path = require('path');
const Database = require('better-sqlite3');

const dbPath = path.join(__dirname, 'mediguide.db');
const db = new Database(dbPath);

db.pragma('journal_mode = WAL');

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

module.exports = db;
