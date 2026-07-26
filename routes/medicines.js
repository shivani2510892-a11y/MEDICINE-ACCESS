const express = require('express');
const router = express.Router();
const db = require('../db');

function getUserIdByDevice(deviceId) {
  const user = db.prepare('SELECT id FROM users WHERE device_id = ?').get(deviceId);
  return user ? user.id : null;
}

function wrapError(res, err, message = 'Database error') {
  console.error(err);
  return res.status(500).json({ success: false, message });
}

router.get('/', (req, res) => {
  const { device_id } = req.query;
  const userId = getUserIdByDevice(device_id);
  if (!userId) return res.status(404).json({ success: false, message: 'Device not registered' });

  try {
    const medicines = db.prepare(`
      SELECT id, user_id, name, rfid_uid, bottle_number, expiry_date, current_quantity, max_quantity, dose_quantity, morning, noon, night, food_timing, active, created_at
      FROM medicines
      WHERE active = 1 AND user_id = ?
      ORDER BY name ASC
    `).all(userId);
    res.json({ success: true, data: medicines });
  } catch (err) {
    wrapError(res, err, 'Unable to load medicines');
  }
});

router.post('/', (req, res) => {
  const { device_id, name, rfid_uid, bottle_number, expiry_date, current_quantity, max_quantity, dose_quantity, morning, noon, night, food_timing } = req.body;
  const userId = getUserIdByDevice(device_id);
  if (!userId) return res.status(404).json({ success: false, message: 'Device not registered' });

  const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    const stmt = db.prepare(`
      INSERT INTO medicines (id, user_id, name, rfid_uid, bottle_number, expiry_date, current_quantity, max_quantity, dose_quantity, morning, noon, night, food_timing)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(id, userId, name, rfid_uid, bottle_number, expiry_date, current_quantity || 0, max_quantity || 0, dose_quantity || '', morning || 0, noon || 0, night || 0, food_timing || 'After Food');
    res.status(201).json({ success: true, data: { id } });
  } catch (err) {
    wrapError(res, err, 'Unable to add medicine');
  }
});

router.put('/:id', (req, res) => {
  const { id } = req.params;
  const { device_id, name, rfid_uid, bottle_number, expiry_date, current_quantity, max_quantity, dose_quantity, morning, noon, night, food_timing, active } = req.body;
  const userId = getUserIdByDevice(device_id);
  if (!userId) return res.status(404).json({ success: false, message: 'Device not registered' });

  try {
    const stmt = db.prepare(`
      UPDATE medicines
      SET name = ?, rfid_uid = ?, bottle_number = ?, expiry_date = ?, current_quantity = ?, max_quantity = ?, dose_quantity = ?, morning = ?, noon = ?, night = ?, food_timing = ?, active = ?
      WHERE id = ? AND user_id = ?
    `);
    stmt.run(name, rfid_uid, bottle_number, expiry_date, current_quantity, max_quantity, dose_quantity, morning, noon, night, food_timing, active !== undefined ? active : 1, id, userId);
    res.json({ success: true, data: { id } });
  } catch (err) {
    wrapError(res, err, 'Unable to update medicine');
  }
});

router.delete('/:id', (req, res) => {
  const { id } = req.params;
  const { device_id } = req.body;
  const userId = getUserIdByDevice(device_id);
  if (!userId) return res.status(404).json({ success: false, message: 'Device not registered' });

  try {
    db.prepare('UPDATE medicines SET active = 0 WHERE id = ? AND user_id = ?').run(id, userId);
    res.json({ success: true, data: { id } });
  } catch (err) {
    wrapError(res, err, 'Unable to delete medicine');
  }
});

router.post('/:id/refill', (req, res) => {
  const { id } = req.params;
  const { device_id } = req.body;
  const userId = getUserIdByDevice(device_id);
  if (!userId) return res.status(404).json({ success: false, message: 'Device not registered' });

  try {
    const medicine = db.prepare('SELECT max_quantity FROM medicines WHERE id = ? AND user_id = ?').get(id, userId);
    if (!medicine) return res.status(404).json({ success: false, message: 'Medicine not found' });
    db.prepare('UPDATE medicines SET current_quantity = max_quantity WHERE id = ? AND user_id = ?').run(id, userId);
    res.json({ success: true, data: { id, current_quantity: medicine.max_quantity } });
  } catch (err) {
    wrapError(res, err, 'Unable to refill medicine');
  }
});

module.exports = router;
