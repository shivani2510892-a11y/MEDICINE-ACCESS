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

export async function getDeviceStatus() {
  const [dashboardRes, settingsRes] = await Promise.all([
    request(`/api/dashboard/today?device_id=${encodeURIComponent(DEVICE_ID)}`),
    request(`/api/settings?device_id=${encodeURIComponent(DEVICE_ID)}`)
  ]);

  const dashboard = dashboardRes.data || {};
  const settings = settingsRes.data || {};

  return {
    patientName: settings.user_name || 'Meenakshi Patti',
    batteryPercentage: dashboard.device?.battery ?? 100,
    deviceStatus: 'Online',
    lastSync: dashboard.device?.lastSeen || new Date().toISOString(),
    wifiStatus: 'Connected',
    firmwareVersion: '2.1.0'
  };
}

export async function setDeviceStatus(data) {
  return request('/api/device/heartbeat', {
    method: 'POST',
    body: JSON.stringify({ device_id: DEVICE_ID, ...data })
  });
}

export async function updateDeviceStatus(fields) {
  return request('/api/device/heartbeat', {
    method: 'POST',
    body: JSON.stringify({ device_id: DEVICE_ID, ...fields })
  });
}
