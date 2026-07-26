# MediGuide Backend

This workspace now includes a Node.js + Express + better-sqlite3 backend for the MediGuide dashboard and device endpoints.

## Setup

```bash
npm install
node seed.js
node server.js
```

The API is available at http://localhost:3000/api.

## Endpoints

- GET /api/medicines
- POST /api/medicines
- PUT /api/medicines/:id
- DELETE /api/medicines/:id
- POST /api/medicines/:id/refill
- GET /api/history
- GET /api/history/stats
- GET /api/notifications
- POST /api/notifications/mark-all-read
- DELETE /api/notifications/:id
- GET /api/dashboard/today
- GET /api/settings
- PUT /api/settings
- POST /api/device/dose
- POST /api/device/sos
- POST /api/device/heartbeat
- GET /api/device/config
