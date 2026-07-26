const db = require('./db');

function seed() {
  const user = db.prepare('SELECT id FROM users WHERE device_id = ?').get('ESP32_MEENAKSHI_01');
  if (!user) {
    db.prepare(`
      INSERT INTO users (name, device_id, emergency_contact)
      VALUES (?, ?, ?)
    `).run('Meenakshi Patti', 'ESP32_MEENAKSHI_01', '+91 94422 32621');
  }

  const existingMedicines = db.prepare('SELECT id FROM medicines').all();
  if (existingMedicines.length > 0) {
    console.log('Database already seeded');
    return;
  }

  const userId = db.prepare('SELECT id FROM users WHERE device_id = ?').get('ESP32_MEENAKSHI_01').id;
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

  for (const med of medicines) {
    insert.run(med.id, userId, med.name, med.rfid_uid, med.bottle_number, med.expiry_date, med.current_quantity, med.max_quantity, med.dose_quantity, med.morning, med.noon, med.night, med.food_timing);
  }

  db.prepare(`
    INSERT OR REPLACE INTO device_status (device_id, battery, wifi_signal, firmware_version)
    VALUES (?, ?, ?, ?)
  `).run('ESP32_MEENAKSHI_01', 82, 'strong', '2.1.0');

  db.prepare(`
    INSERT OR REPLACE INTO device_config (device_id, volume, audible_alerts, language, reminder_repeat_min, grace_period_min)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run('ESP32_MEENAKSHI_01', 100, 1, 'ta', 10, 30);

  console.log('Seed complete');
}

seed();
