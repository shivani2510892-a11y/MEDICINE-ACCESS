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

function mapSession(slot) {
  if (slot === 'SLOT_MORNING') return 'Morning';
  if (slot === 'SLOT_NOON') return 'Afternoon';
  if (slot === 'SLOT_NIGHT') return 'Evening';
  return slot || 'Morning';
}

function mapStatus(status) {
  return status === 'taken' ? 'Taken' : 'Missed';
}

function mapHistoryRow(row) {
  return {
    id: row.id,
    medicineId: row.medicine_id,
    medicineName: row.medicine_name || row.medicine_id,
    date: row.timestamp ? row.timestamp.slice(0, 10) : '',
    session: mapSession(row.slot),
    status: mapStatus(row.status),
    timeTaken: row.timestamp || ''
  };
}

export async function getAllHistory() {
  const response = await request(`/api/history?device_id=${encodeURIComponent(DEVICE_ID)}`);
  return (response.data || []).map(mapHistoryRow);
}

export async function getHistoryByDate(date) {
  const response = await request(`/api/history?device_id=${encodeURIComponent(DEVICE_ID)}&date=${encodeURIComponent(date)}`);
  return (response.data || []).map(mapHistoryRow);
}

export async function getHistoryByDateAndSession(date, session) {
  const response = await request(`/api/history?device_id=${encodeURIComponent(DEVICE_ID)}&date=${encodeURIComponent(date)}`);
  return (response.data || []).filter(item => mapSession(item.slot) === session).map(mapHistoryRow);
}

export async function addHistoryRecord(data) {
  return request('/api/device/dose', {
    method: 'POST',
    body: JSON.stringify({ device_id: DEVICE_ID, ...data })
  });
}

export function buildDailyAdherenceMap(records) {
  const byDate = {};

  records.forEach(r => {
    if (!byDate[r.date]) byDate[r.date] = { taken: 0, missed: 0 };
    if (r.status === 'Taken') byDate[r.date].taken++;
    else byDate[r.date].missed++;
  });

  const statusMap = {};
  Object.entries(byDate).forEach(([date, counts]) => {
    if (counts.missed === 0) statusMap[date] = 'completed';
    else if (counts.taken === 0) statusMap[date] = 'missed';
    else statusMap[date] = 'partial';
  });

  return statusMap;
}
