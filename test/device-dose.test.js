const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const deviceRouter = require('../routes/device');
const db = require('../db');

async function startTestServer() {
  const app = express();
  app.use(express.json());
  app.use('/api/device', deviceRouter);
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  return server;
}

test('recording a taken RFID dose reduces medicine quantity', async () => {
  const server = await startTestServer();
  const { port } = server.address();

  const deviceId = 'TEST_DEVICE_RFID_01';
  const medicineId = `test-med-${Date.now()}`;

  db.prepare('INSERT INTO users (name, device_id) VALUES (?, ?)').run('Test User', deviceId);
  const userId = db.prepare('SELECT id FROM users WHERE device_id = ?').get(deviceId).id;
  db.prepare(`
    INSERT INTO medicines (id, user_id, name, rfid_uid, bottle_number, current_quantity, max_quantity, dose_quantity, morning, noon, night, food_timing)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 0, 'After Food')
  `).run(medicineId, userId, 'Test Medicine', 'RFID-123', 'B-999', 10, 10, '2 tablets');

  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/device/dose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        device_id: deviceId,
        rfid_uid: 'RFID-123',
        medicine_name: 'Test Medicine',
        slot: 'SLOT_MORNING',
        status: 'taken'
      })
    });

    assert.equal(response.status, 201);

    const updated = db.prepare('SELECT current_quantity FROM medicines WHERE id = ?').get(medicineId);
    assert.equal(updated.current_quantity, 8);
  } finally {
    db.prepare('DELETE FROM doses WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM medicines WHERE id = ?').run(medicineId);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    server.close();
  }
});
