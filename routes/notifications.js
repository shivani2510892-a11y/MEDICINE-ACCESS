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
    const notifications = db.prepare(`
      SELECT id, user_id, text, type, read, created_at
      FROM notifications
      WHERE user_id = ?
      ORDER BY created_at DESC
    `).all(userId);
    res.json({ success: true, data: notifications });
  } catch (err) {
    wrapError(res, err, 'Unable to load notifications');
  }
});

router.post('/mark-all-read', (req, res) => {
  const { device_id } = req.body;
  const userId = getUserIdByDevice(device_id);
  if (!userId) return res.status(404).json({ success: false, message: 'Device not registered' });

  try {
    db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(userId);
    res.json({ success: true, data: { marked: true } });
  } catch (err) {
    wrapError(res, err, 'Unable to mark notifications as read');
  }
});

router.delete('/:id', (req, res) => {
  const { id } = req.params;
  const { device_id } = req.body;
  const userId = getUserIdByDevice(device_id);
  if (!userId) return res.status(404).json({ success: false, message: 'Device not registered' });

  try {
    db.prepare('DELETE FROM notifications WHERE id = ? AND user_id = ?').run(id, userId);
    res.json({ success: true, data: { id } });
  } catch (err) {
    wrapError(res, err, 'Unable to delete notification');
  }
});

module.exports = router;
