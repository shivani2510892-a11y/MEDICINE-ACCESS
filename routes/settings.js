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
    const settings = db.prepare('SELECT device_id, volume, audible_alerts, language, reminder_repeat_min, grace_period_min FROM device_config WHERE device_id = ?').get(device_id);
    const user = db.prepare('SELECT name, emergency_contact FROM users WHERE id = ?').get(userId);
    res.json({ success: true, data: { device_id, user_name: user ? user.name : '', emergency_contact: user ? user.emergency_contact : '', ...settings } });
  } catch (err) {
    wrapError(res, err, 'Unable to load settings');
  }
});

router.put('/', (req, res) => {
  const { device_id, volume, audible_alerts, language, reminder_repeat_min, grace_period_min, emergency_contact } = req.body;
  const userId = getUserIdByDevice(device_id);
  if (!userId) return res.status(404).json({ success: false, message: 'Device not registered' });

  try {
    db.prepare(`
      INSERT INTO device_config (device_id, volume, audible_alerts, language, reminder_repeat_min, grace_period_min, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(device_id) DO UPDATE SET volume = excluded.volume, audible_alerts = excluded.audible_alerts, language = excluded.language, reminder_repeat_min = excluded.reminder_repeat_min, grace_period_min = excluded.grace_period_min, updated_at = CURRENT_TIMESTAMP
    `).run(device_id, volume || 100, audible_alerts !== undefined ? audible_alerts : 1, language || 'ta', reminder_repeat_min || 10, grace_period_min || 30);

    if (emergency_contact !== undefined) {
      db.prepare('UPDATE users SET emergency_contact = ? WHERE id = ?').run(emergency_contact, userId);
    }
    res.json({ success: true, data: { device_id } });
  } catch (err) {
    wrapError(res, err, 'Unable to update settings');
  }
});

module.exports = router;
