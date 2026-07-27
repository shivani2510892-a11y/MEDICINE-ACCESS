const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../db');
const seed = require('../seed');

test('seed populates default device user and medicines', () => {
  const user = db.prepare('SELECT id FROM users WHERE device_id = ?').get('ESP32_MEENAKSHI_01');
  assert.ok(user, 'default user should be created');

  const medicines = db.prepare('SELECT id FROM medicines WHERE user_id = ?').all(user.id);
  assert.ok(medicines.length > 0, 'default medicines should be seeded');
});
