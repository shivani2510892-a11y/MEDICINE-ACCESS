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
  const { device_id, date, month } = req.query;
  const userId = getUserIdByDevice(device_id);
  if (!userId) return res.status(404).json({ success: false, message: 'Device not registered' });

  try {
    if (date) {
      const rows = db.prepare(`
        SELECT id, user_id, medicine_id, slot, status, rfid_uid, timestamp
        FROM doses
        WHERE user_id = ? AND substr(timestamp, 1, 10) = ?
        ORDER BY timestamp ASC
      `).all(userId, date);
      return res.json({ success: true, data: rows });
    }

    if (month) {
      const rows = db.prepare(`
        SELECT id, user_id, medicine_id, slot, status, rfid_uid, timestamp
        FROM doses
        WHERE user_id = ? AND substr(timestamp, 1, 7) = ?
        ORDER BY timestamp ASC
      `).all(userId, month);
      return res.json({ success: true, data: rows });
    }

    res.json({ success: true, data: [] });
  } catch (err) {
    wrapError(res, err, 'Unable to load history');
  }
});

router.get('/stats', (req, res) => {
  const { device_id } = req.query;
  const userId = getUserIdByDevice(device_id);
  if (!userId) return res.status(404).json({ success: false, message: 'Device not registered' });

  try {
    const total = db.prepare('SELECT COUNT(*) AS count FROM doses WHERE user_id = ?').get(userId).count;
    const taken = db.prepare("SELECT COUNT(*) AS count FROM doses WHERE user_id = ? AND status = 'taken'").get(userId).count;
    const percentage = total > 0 ? Math.round((taken / total) * 100) : 0;
    res.json({ success: true, data: { taken, total, percentage } });
  } catch (err) {
    wrapError(res, err, 'Unable to load history stats');
  }
});

module.exports = router;
