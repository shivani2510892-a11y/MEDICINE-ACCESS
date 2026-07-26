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

router.get('/today', (req, res) => {
  const { device_id } = req.query;
  const userId = getUserIdByDevice(device_id);
  if (!userId) return res.status(404).json({ success: false, message: 'Device not registered' });

  try {
    const today = new Date().toISOString().slice(0, 10);
    const totalMeds = db.prepare('SELECT COUNT(*) AS count FROM medicines WHERE user_id = ? AND active = 1').get(userId).count;
    const totalDoses = db.prepare('SELECT COUNT(*) AS count FROM medicines WHERE user_id = ? AND active = 1 AND (morning = 1 OR noon = 1 OR night = 1)').get(userId).count * 3;
    const taken = db.prepare("SELECT COUNT(*) AS count FROM doses WHERE user_id = ? AND status = 'taken' AND substr(timestamp, 1, 10) = ?").get(userId, today).count;
    const percentage = totalDoses > 0 ? Math.round((taken / totalDoses) * 100) : 0;
    const status = db.prepare('SELECT battery, last_seen FROM device_status WHERE device_id = ?').get(device_id);

    const sessions = {
      morning: { status: 'pending', meds: [] },
      noon: { status: 'pending', meds: [] },
      night: { status: 'pending', meds: [] }
    };

    const rows = db.prepare('SELECT name, morning, noon, night FROM medicines WHERE user_id = ? AND active = 1').all(userId);
    rows.forEach((med) => {
      if (med.morning) sessions.morning.meds.push({ name: med.name });
      if (med.noon) sessions.noon.meds.push({ name: med.name });
      if (med.night) sessions.night.meds.push({ name: med.name });
    });

    res.json({
      success: true,
      data: {
        adherence: { taken, total: totalDoses, percentage },
        sessions,
        device: {
          battery: status ? status.battery : 100,
          lastSeen: status ? status.last_seen : new Date().toISOString(),
          online: true
        }
      }
    });
  } catch (err) {
    wrapError(res, err, 'Unable to load dashboard');
  }
});

module.exports = router;
