const payload = {
  device_id: 'ESP32_MEENAKSHI_01',
  rfid_uid: '04:8f:ed:5e:be:2a:81',
  medicine_name: 'Metformin',
  slot: 'SLOT_MORNING',
  status: 'taken'
};

fetch('http://localhost:3000/api/device/dose', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload)
})
  .then(async (res) => {
    const text = await res.text();
    console.log(text);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
