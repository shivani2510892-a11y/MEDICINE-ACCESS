const DEVICE_ID = "ESP32_MEENAKSHI_01";

async function request(path, options = {}) {
  const response = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.message || 'Request failed');
  }
  return payload;
}

function mapMedicine(row) {
  return {
    id: row.id,
    medicineName: row.name,
    rfidUid: row.rfid_uid,
    bottleNumber: row.bottle_number,
    doseQuantity: row.dose_quantity,
    currentQuantity: row.current_quantity,
    maxQuantity: row.max_quantity,
    expiryDate: row.expiry_date,
    morning: !!row.morning,
    afternoon: !!row.noon,
    evening: !!row.night,
    beforeAfterFood: row.food_timing,
    scheduledTime: ''
  };
}

export async function getMedicines() {
  const response = await request(`/api/medicines?device_id=${encodeURIComponent(DEVICE_ID)}`);
  return (response.data || []).map(mapMedicine);
}

export async function addMedicine(data) {
  const payload = {
    device_id: DEVICE_ID,
    name: data.medicineName,
    rfid_uid: data.rfidUid || 'PENDING_SCAN',
    bottle_number: data.bottleNumber,
    expiry_date: data.expiryDate,
    current_quantity: data.currentQuantity ?? 0,
    max_quantity: data.maxQuantity ?? data.currentQuantity ?? 0,
    dose_quantity: data.doseQuantity,
    morning: data.morning ? 1 : 0,
    noon: data.afternoon ? 1 : 0,
    night: data.evening ? 1 : 0,
    food_timing: data.beforeAfterFood || 'After Food'
  };
  const response = await request('/api/medicines', { method: 'POST', body: JSON.stringify(payload) });
  return response.data?.id;
}

export async function updateMedicine(id, fields) {
  const payload = {
    device_id: DEVICE_ID,
    name: fields.medicineName,
    rfid_uid: fields.rfidUid || 'PENDING_SCAN',
    bottle_number: fields.bottleNumber,
    expiry_date: fields.expiryDate,
    current_quantity: fields.currentQuantity ?? 0,
    max_quantity: fields.maxQuantity ?? fields.currentQuantity ?? 0,
    dose_quantity: fields.doseQuantity,
    morning: fields.morning ? 1 : 0,
    noon: fields.afternoon ? 1 : 0,
    night: fields.evening ? 1 : 0,
    food_timing: fields.beforeAfterFood || 'After Food',
    active: 1
  };
  await request(`/api/medicines/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
}

export async function deleteMedicine(id) {
  await request(`/api/medicines/${id}`, { method: 'DELETE', body: JSON.stringify({ device_id: DEVICE_ID }) });
}

export async function refillMedicine(id, maxQty) {
  await request(`/api/medicines/${id}/refill`, { method: 'POST', body: JSON.stringify({ device_id: DEVICE_ID }) });
}
