const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(cors());
app.use(morgan('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(__dirname));

const medicinesRouter = require('./routes/medicines');
const historyRouter = require('./routes/history');
const notificationsRouter = require('./routes/notifications');
const dashboardRouter = require('./routes/dashboard');
const settingsRouter = require('./routes/settings');
const deviceRouter = require('./routes/device');

app.use('/api/medicines', medicinesRouter);
app.use('/api/history', historyRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/device', deviceRouter);

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`MediGuide server running on http://localhost:${PORT}`);
  console.log('RFID dose tracking is enabled. Scanning a tag will reduce stock and record the dose.');
}).on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.warn(`Port ${PORT} is busy. Trying ${PORT + 1}...`);
    app.listen(PORT + 1, () => {
      console.log(`MediGuide server running on http://localhost:${PORT + 1}`);
    });
  } else {
    throw err;
  }
});
