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

router.post('/dose', (req, res) => {
  const { device_id, rfid_uid, medicine_name, slot, status } = req.body;
  const userId = getUserIdByDevice(device_id);
  if (!userId) return res.status(404).json({ success: false, message: 'Device not registered' });

  const medicine = db.prepare('SELECT id, name, current_quantity FROM medicines WHERE user_id = ? AND rfid_uid = ? AND active = 1').get(userId, rfid_uid);
  const medicineId = medicine ? medicine.id : null;
  try {
    if (medicineId && status === 'taken' && medicine.current_quantity > 0) {
      const newQuantity = Math.max(0, medicine.current_quantity - 1);
      db.prepare('UPDATE medicines SET current_quantity = ? WHERE id = ? AND user_id = ?').run(newQuantity, medicineId, userId);
      console.log(`[RFID] ${medicine_name || medicine.name} taken -> quantity ${newQuantity}`);
    }

    db.prepare('INSERT INTO doses (user_id, medicine_id, slot, status, rfid_uid) VALUES (?, ?, ?, ?, ?)').run(userId, medicineId, slot, status, rfid_uid);

    let text = `${medicine_name || 'Medicine'} marked ${status}`;
    let type = 'primary';
    if (status === 'taken') { type = 'success'; text = `${medicine_name || 'Medicine'} taken successfully`; }
    else if (status === 'wrong' || status === 'duplicate') { type = 'warning'; text = `Check ${medicine_name || 'medicine'} dose`; }
    else if (status === 'missed') { type = 'danger'; text = `Missed dose for ${medicine_name || 'medicine'}`; }
    db.prepare('INSERT INTO notifications (user_id, text, type) VALUES (?, ?, ?)').run(userId, text, type);

    res.status(201).json({ success: true, data: { user_id: userId, medicine_id: medicineId, slot, status } });
  } catch (err) {
    wrapError(res, err, 'Unable to record dose');
  }
});

router.post('/sos', (req, res) => {
  const { device_id, event_type } = req.body;
  const userId = getUserIdByDevice(device_id);
  if (!userId) return res.status(404).json({ success: false, message: 'Device not registered' });

  try {
    db.prepare('INSERT INTO sos_events (user_id, event_type) VALUES (?, ?)').run(userId, event_type);
    db.prepare('INSERT INTO notifications (user_id, text, type) VALUES (?, ?, ?)').run(userId, `SOS alert triggered: ${event_type}`, 'danger');
    res.status(201).json({ success: true, data: { user_id: userId, event_type } });
  } catch (err) {
    wrapError(res, err, 'Unable to record SOS event');
  }
});

router.post('/heartbeat', (req, res) => {
  const { device_id, battery, wifi_signal } = req.body;
  try {
    db.prepare(`
      INSERT INTO device_status (device_id, battery, wifi_signal, last_seen)
      VALUES (?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(device_id) DO UPDATE SET battery = excluded.battery, wifi_signal = excluded.wifi_signal, last_seen = CURRENT_TIMESTAMP
    `).run(device_id, battery || 100, wifi_signal || 'unknown');
    res.json({ success: true, data: { device_id } });
  } catch (err) {
    wrapError(res, err, 'Unable to update device status');
  }
});

router.get('/config', (req, res) => {
  const { device_id } = req.query;
  try {
    const config = db.prepare('SELECT volume, language FROM device_config WHERE device_id = ?').get(device_id);
    const user = db.prepare('SELECT id FROM users WHERE device_id = ?').get(device_id);
    const medicines = db.prepare('SELECT rfid_uid, name, food_timing, morning, noon, night FROM medicines WHERE user_id = ? AND active = 1').all(user ? user.id : -1);
    const data = {
      volume: config ? config.volume : 100,
      language: config ? config.language : 'ta',
      medicines: medicines.map(m => ({
        rfidUid: m.rfid_uid,
        name: m.name,
        foodTiming: m.food_timing,
        morning: !!m.morning,
        noon: !!m.noon,
        night: !!m.night
      }))
    };
    res.json({ success: true, data });
  } catch (err) {
    wrapError(res, err, 'Unable to load device config');
  }
});

module.exports = router;
