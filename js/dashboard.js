/**
 * Smart Medicine Management System - Dashboard Controller
 * Updates live clock, active sessions, and dynamic UI elements:
 * metrics, progress wheel, timeline schedule, database table, stock alerts, activity feed, and Chart.js analytics.
 */

const Dashboard = {
    weeklyChart: null,
    sessionChart: null,

    /**
     * Start clock and trigger full UI render.
     */
    init() {
        this.startClock();
        this.renderAll();
    },

    /**
     * Trigger rendering of all UI blocks.
     */
    renderAll() {
        this.renderMetrics();
        this.renderTimeline();
        this.renderTable();
        this.renderStockAlerts();
        this.renderHistory();
        this.renderNotifications();
        this.renderCharts();
    },

    /**
     * Live Clock & Calendar Date
     */
    startClock() {
        const clockEl = document.getElementById('clock');
        const dateEl = document.getElementById('todayDate');
        const sessionCardEl = document.getElementById('currentSession');

        const updateTime = () => {
            const now = new Date();
            
            // Format Clock: HH:MM:SS AM/PM
            clockEl.textContent = now.toLocaleTimeString([], { hour12: true });

            // Format Calendar Date: Friday, July 31, 2026
            const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
            dateEl.textContent = now.toLocaleDateString('en-US', options);

            // Update Current Session display
            const sessionName = this.getCurrentSessionName();
            sessionCardEl.textContent = sessionName.toUpperCase();
            
            // Set session card visual indicator
            sessionCardEl.className = 'session-display ' + sessionName.toLowerCase();
        };

        updateTime();
        setInterval(updateTime, 1000);
    },

    /**
     * Determine current session based on time of day:
     * - Morning: 06:00 to 11:59 (6AM to 12PM)
     * - Noon: 12:00 to 17:59 (12PM to 6PM)
     * - Night: 18:00 to 05:59 (6PM to 6AM)
     */
    getCurrentSessionName() {
        const hour = new Date().getHours();
        if (hour >= 6 && hour < 12) {
            return 'Morning';
        } else if (hour >= 12 && hour < 18) {
            return 'Noon';
        } else {
            return 'Night';
        }
    },

    /**
     * Calculate and display today's progress card metrics.
     */
    renderMetrics() {
        const medicines = MedicineManager.getAll();
        
        // Total doses today is the sum of all scheduled sessions across all medicines
        const totalDoses = medicines.length;
        
        // Count statuses
        const takenDoses = medicines.filter(m => m.status === 'Taken').length;
        const missedDoses = medicines.filter(m => m.status === 'Missed').length;
        const remainingDoses = medicines.filter(m => m.status === 'Pending').length;

        // Adherence percentage
        const totalChecked = takenDoses + missedDoses;
        const adherencePct = totalChecked > 0 ? Math.round((takenDoses / totalChecked) * 100) : 0;
        const completionPct = totalDoses > 0 ? Math.round((takenDoses / totalDoses) * 100) : 0;

        // Set card texts
        document.getElementById('todayMedicine').textContent = totalDoses;
        document.getElementById('takenCount').textContent = takenDoses;
        document.getElementById('remainingCount').textContent = remainingDoses;
        document.getElementById('adherence').textContent = adherencePct + '%';

        // Update progress circle SVG dashoffset
        // Circumference of R=70 is ~439.8
        const circle = document.getElementById('progressCircle');
        if (circle) {
            const circumference = 2 * Math.PI * 70;
            circle.style.strokeDasharray = circumference;
            const offset = circumference - (completionPct / 100) * circumference;
            circle.style.strokeDashoffset = offset;
        }
        document.getElementById('progressPercent').textContent = completionPct + '%';

        // Render Next Reminder Card
        this.renderNextReminder(medicines);
    },

    /**
     * Compute and render the next scheduled reminder card.
     */
    renderNextReminder(medicines) {
        const nextReminderEl = document.getElementById('nextReminder');
        const nextReminderDescEl = nextReminderEl.nextElementSibling;

        if (medicines.length === 0) {
            nextReminderEl.textContent = 'None';
            nextReminderDescEl.textContent = 'No medicines scheduled';
            return;
        }

        const now = new Date();
        const currentMin = now.getHours() * 60 + now.getMinutes();

        // Convert reminderTimes to minutes for sorting
        const upcoming = medicines.map(m => {
            const [h, min] = m.reminderTime.split(':').map(Number);
            let targetMin = h * 60 + min;
            
            // If the time has already passed today, consider it for tomorrow (+1440 min)
            if (targetMin < currentMin) {
                targetMin += 1440;
            }
            return { med: m, targetMin, timeStr: m.reminderTime };
        });

        // Sort by closest time
        upcoming.sort((a, b) => a.targetMin - b.targetMin);

        if (upcoming.length > 0) {
            const nextTime = upcoming[0].timeStr;
            // Format 24h to 12h AM/PM
            let [h, m] = nextTime.split(':').map(Number);
            const ampm = h >= 12 ? 'PM' : 'AM';
            h = h % 12 || 12;
            const time12 = `${h}:${m.toString().padStart(2, '0')} ${ampm}`;

            // Find all medicines sharing this reminder time
            const matchingMeds = upcoming
                .filter(u => u.timeStr === nextTime)
                .map(u => u.med.name);

            const distinctMeds = [...new Set(matchingMeds)];

            nextReminderEl.textContent = time12;
            nextReminderDescEl.textContent = distinctMeds.join(', ');
        } else {
            nextReminderEl.textContent = '--:--';
            nextReminderDescEl.textContent = 'No upcoming reminders';
        }
    },

    /**
     * Render the Today's Schedule timeline.
     */
    renderTimeline() {
        const medicines = MedicineManager.getAll();
        const currentSession = this.getCurrentSessionName();

        const sessions = {
            Morning: { listId: 'morningList', boxClass: '.session-box.morning' },
            Noon: { listId: 'noonList', boxClass: '.session-box.noon' },
            Night: { listId: 'nightList', boxClass: '.session-box.night' }
        };

        // 1. Highlight current session card
        Object.keys(sessions).forEach(s => {
            const box = document.querySelector(sessions[s].boxClass);
            if (box) {
                if (s === currentSession) {
                    box.classList.add('active');
                } else {
                    box.classList.remove('active');
                }
            }
        });

        // 2. Render list items
        Object.keys(sessions).forEach(s => {
            const listEl = document.getElementById(sessions[s].listId);
            if (!listEl) return;

            const sessionMeds = medicines.filter(m => m.session === s);
            listEl.innerHTML = '';

            if (sessionMeds.length === 0) {
                listEl.innerHTML = `<li class="no-meds">No doses scheduled</li>`;
                return;
            }

            sessionMeds.forEach(med => {
                const li = document.createElement('li');
                li.className = `schedule-item ${med.status.toLowerCase()}`;
                
                // Format time to 12h
                let [h, m] = med.reminderTime.split(':').map(Number);
                const ampm = h >= 12 ? 'PM' : 'AM';
                h = h % 12 || 12;
                const time12 = `${h}:${m.toString().padStart(2, '0')} ${ampm}`;

                const foodLabel = med.beforeFood ? 'Before Food' : 'After Food';

                li.innerHTML = `
                    <div class="item-meta">
                        <span class="med-name">${med.name}</span>
                        <span class="med-details">${time12} | ${foodLabel}</span>
                    </div>
                    <div class="item-actions">
                        ${med.status === 'Pending' ? `
                            <button onclick="window.appMarkTaken('${med.id}')" class="btn-check" title="Mark Taken">
                                <i class="fa-solid fa-check"></i>
                            </button>
                            <button onclick="window.appMarkMissed('${med.id}')" class="btn-cross" title="Mark Missed">
                                <i class="fa-solid fa-xmark"></i>
                            </button>
                        ` : `
                            <span class="status-badge ${med.status.toLowerCase()}">
                                ${med.status === 'Taken' ? '<i class="fa-solid fa-circle-check"></i> Taken' : '<i class="fa-solid fa-circle-xmark"></i> Missed'}
                            </span>
                        `}
                    </div>
                `;
                listEl.appendChild(li);
            });
        });
    },

    /**
     * Render the Medicine Management table with search, filter, and sorting.
     */
    renderTable() {
        const tbody = document.getElementById('medicineTableBody');
        if (!tbody) return;

        let list = [...MedicineManager.getAll()];

        // 1. Apply Search
        const searchInput = document.getElementById('searchMedicine');
        if (searchInput && searchInput.value.trim() !== '') {
            const query = searchInput.value.toLowerCase().trim();
            list = list.filter(m => 
                m.name.toLowerCase().includes(query) || 
                m.rfid.toLowerCase().includes(query)
            );
        }

        // 2. Apply Filters (Session and Status)
        const filterSession = document.getElementById('filterSession');
        if (filterSession && filterSession.value !== 'all') {
            const sessionVal = filterSession.value;
            list = list.filter(m => m.session === sessionVal);
        }

        const filterStatus = document.getElementById('filterStatus');
        if (filterStatus && filterStatus.value !== 'all') {
            const statusVal = filterStatus.value;
            list = list.filter(m => m.status === statusVal);
        }

        // 3. Apply Sort
        const sortEl = document.getElementById('sortMedicine');
        if (sortEl) {
            const sortBy = sortEl.value;
            if (sortBy === 'name') {
                list.sort((a, b) => a.name.localeCompare(b.name));
            } else if (sortBy === 'quantity') {
                list.sort((a, b) => a.quantity - b.quantity);
            } else if (sortBy === 'time') {
                list.sort((a, b) => a.reminderTime.localeCompare(b.reminderTime));
            }
        }

        // 4. Render Table Rows
        tbody.innerHTML = '';
        if (list.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="8" style="text-align: center; padding: 2rem; color: var(--text-secondary);">
                        <i class="fa-solid fa-folder-open" style="font-size: 2rem; margin-bottom: 0.5rem; display: block;"></i>
                        No medicines match the criteria.
                    </td>
                </tr>
            `;
            return;
        }

        list.forEach(med => {
            const tr = document.createElement('tr');
            
            // Format time to 12h
            let [h, m] = med.reminderTime.split(':').map(Number);
            const ampm = h >= 12 ? 'PM' : 'AM';
            h = h % 12 || 12;
            const time12 = `${h}:${m.toString().padStart(2, '0')} ${ampm}`;

            tr.innerHTML = `
                <td>
                    <div style="font-weight: 500;"><span class="slot-chip">${String(med.slot || 0).padStart(2, '0')}</span> ${med.name}${window.Health && Health.isEssential(med) ? ` <span class="important-chip" title="Taken first, alerts sooner if missed"><i class="fa-solid fa-star"></i> ${Health.info(med.purpose).label}</span>` : ''}</div>
                    <small style="color: var(--text-secondary); font-size: 0.75rem;">${med.dose || '1 tablet'}</small><br>
                    <small style="color: var(--text-secondary); font-size: 0.75rem;">UID: ${med.rfid || 'N/A'}</small>
                </td>
                <td>
                    <span class="stock-badge ${med.quantity <= 2 ? 'critical' : med.quantity <= 5 ? 'warning' : 'ok'}">
                        ${med.quantity} tabs
                    </span>
                </td>
                <td>${med.session}</td>
                <td>${med.beforeFood ? 'Yes' : 'No'}</td>
                <td>${time12}</td>
                <td>
                    <span class="status ${med.status.toLowerCase()}">
                        ${med.status}
                    </span>
                </td>
                <td>
                    <div class="table-actions-buttons">
                        ${med.status === 'Pending' ? `
                            <button onclick="window.appMarkTaken('${med.id}')" class="btn-table btn-taken" title="Mark Taken">
                                <i class="fa-solid fa-check"></i>
                            </button>
                            <button onclick="window.appMarkMissed('${med.id}')" class="btn-table btn-missed" title="Mark Missed">
                                <i class="fa-solid fa-xmark"></i>
                            </button>
                        ` : `
                            <button onclick="window.appMarkPending('${med.id}')" class="btn-table btn-pending" title="Reset to Pending">
                                <i class="fa-solid fa-arrow-rotate-left"></i>
                            </button>
                        `}
                        <button onclick="window.appOpenEditModal('${med.id}')" class="btn-table btn-edit" title="Edit Medicine">
                            <i class="fa-solid fa-pen"></i>
                        </button>
                        <button onclick="window.appDeleteMedicine('${med.id}')" class="btn-table btn-delete" title="Delete Medicine">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    </div>
                </td>
            `;
            tbody.appendChild(tr);
        });
    },

    /**
     * Render Low Stock Warnings widget.
     */
    renderStockAlerts() {
        const container = document.querySelector('.stock-container');
        if (!container) return;

        const medicines = MedicineManager.getAll();
        
        // Remove duplicates by medicine name to show overall stock alert
        const uniqueMeds = [];
        const seen = new Set();
        medicines.forEach(m => {
            const key = m.name.toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                uniqueMeds.push(m);
            }
        });

        // Filter alerts (qty <= 5)
        const lowStock = uniqueMeds.filter(m => m.quantity <= 5);

        container.innerHTML = '';
        if (lowStock.length === 0) {
            container.innerHTML = `
                <div class="stock-card ok">
                    <i class="fa-solid fa-circle-check"></i>
                    <div>
                        <h3>All Stocks Optimal</h3>
                        <p>All medicines have sufficient stock availability.</p>
                    </div>
                </div>
            `;
            return;
        }

        lowStock.forEach(med => {
            const card = document.createElement('div');
            const isCritical = med.quantity <= 2;
            card.className = `stock-card ${isCritical ? 'critical' : 'warning'}`;
            
            card.innerHTML = `
                <i class="fa-solid ${isCritical ? 'fa-circle-xmark' : 'fa-triangle-exclamation'}"></i>
                <div>
                    <h3>${med.name}</h3>
                    <p>${isCritical ? 'Critical Refill' : 'Low Stock'}: Only <strong>${med.quantity}</strong> tablets remaining.</p>
                </div>
            `;
            container.appendChild(card);
        });
    },

    /**
     * Render recent activity timeline logs.
     */
    renderHistory() {
        const listEl = document.getElementById('historyList');
        if (!listEl) return;

        const history = StorageManager.getHistory();
        listEl.innerHTML = '';

        if (history.length === 0) {
            listEl.innerHTML = `<div class="no-activity">No medicine activity logged yet.</div>`;
            return;
        }

        // Show last 10 log items
        const recentLogs = history.slice(0, 10);
        recentLogs.forEach(item => {
            const div = document.createElement('div');
            div.className = 'history-item';

            const successClass = item.status === 'Taken' ? 'history-success' : 'history-pending';
            const icon = item.status === 'Taken' 
                ? '<i class="fa-solid fa-check" style="color: var(--success);"></i>'
                : '<i class="fa-solid fa-xmark" style="color: var(--danger);"></i>';

            div.innerHTML = `
                <div style="display: flex; gap: 0.75rem; align-items: center;">
                    <div class="hist-icon-box ${item.status.toLowerCase()}">${icon}</div>
                    <div>
                        <h4>${item.name}</h4>
                        <small>${item.session} Session | ${item.time}</small>
                    </div>
                </div>
                <div>
                    <span class="${successClass}">${item.status}</span>
                    <div style="font-size: 0.65rem; color: var(--text-secondary); text-align: right; margin-top: 0.2rem;">${item.date}</div>
                </div>
            `;
            listEl.appendChild(div);
        });
    },

    /**
     * Render dynamic notifications drawer panel and top bar badge count.
     */
    renderNotifications() {
        const badge = document.querySelector('.navbar .badge');
        const listContainer = document.querySelector('.notification-body');
        
        if (!listContainer) return;

        const notifs = NotificationManager.notifications;
        const unreadCount = notifs.filter(n => !n.read).length;

        // Update badge count
        if (badge) {
            if (unreadCount > 0) {
                badge.style.display = 'block';
                badge.textContent = unreadCount;
            } else {
                badge.style.display = 'none';
            }
        }

        // Render drawer items
        listContainer.innerHTML = '';
        if (notifs.length === 0) {
            listContainer.innerHTML = `
                <div style="text-align: center; padding: 2rem; color: var(--text-secondary);">
                    <i class="fa-solid fa-bell-slash" style="font-size: 2rem; display: block; margin-bottom: 0.5rem;"></i>
                    No notifications available
                </div>
            `;
            return;
        }

        notifs.forEach(notif => {
            const item = document.createElement('div');
            item.className = `notification-item ${notif.read ? '' : 'unread'}`;
            
            let iconClass = 'blue';
            let iconMarkup = '<i class="fa-solid fa-pills"></i>';

            if (notif.type === 'success') {
                iconClass = 'green';
                iconMarkup = '<i class="fa-solid fa-circle-check"></i>';
            } else if (notif.type === 'warning') {
                iconClass = 'red';
                iconMarkup = '<i class="fa-solid fa-triangle-exclamation"></i>';
            }

            item.innerHTML = `
                <div class="notification-icon ${iconClass}">
                    ${iconMarkup}
                </div>
                <div style="flex: 1;">
                    <h4>${notif.title}</h4>
                    <p>${notif.message}</p>
                    <small>${notif.time}</small>
                </div>
            `;
            listContainer.appendChild(item);
        });
    },

    /**
     * Render Analytics Charts using Chart.js
     */
    renderCharts() {
        const weeklyCtx = document.getElementById('weeklyChart');
        const sessionCtx = document.getElementById('sessionChart');
        
        if (!weeklyCtx || !sessionCtx) return;

        const history = StorageManager.getHistory();
        const medicines = MedicineManager.getAll();

        // ════════ 1. WEEKLY ADHERENCE CHART ════════
        // We will calculate adherence over the last 7 calendar days
        const labels = [];
        const adherenceData = [];
        
        for (let i = 6; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            const dateStr = d.toDateString();
            const dayLabel = d.toLocaleDateString('en-US', { weekday: 'short' }); // e.g. "Fri"
            labels.push(dayLabel);

            // Filter history for this date
            const dayLogs = history.filter(h => h.date === dateStr);
            if (dayLogs.length > 0) {
                const taken = dayLogs.filter(h => h.status === 'Taken').length;
                const total = dayLogs.length;
                adherenceData.push(Math.round((taken / total) * 100));
            } else {
                // If it is today, show current adherence, otherwise seed mock baseline for visual completeness
                if (i === 0) {
                    const todayMeds = medicines;
                    const takenToday = todayMeds.filter(m => m.status === 'Taken').length;
                    const totalToday = todayMeds.filter(m => m.status !== 'Pending').length;
                    adherenceData.push(totalToday > 0 ? Math.round((takenToday / totalToday) * 100) : 0);
                } else {
                    // Seed realistic base values (e.g. 70-100%) so the chart isn't empty on first install
                    const mockBaselines = [85, 90, 80, 100, 95, 90];
                    adherenceData.push(mockBaselines[i - 1] || 90);
                }
            }
        }

        // Destroy existing chart to prevent canvas error
        if (this.weeklyChart) this.weeklyChart.destroy();

        this.weeklyChart = new Chart(weeklyCtx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Adherence Rate (%)',
                    data: adherenceData,
                    backgroundColor: 'rgba(37, 99, 235, 0.85)', // primary
                    borderColor: 'rgb(37, 99, 235)',
                    borderWidth: 1,
                    borderRadius: 6,
                    barPercentage: 0.6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: {
                        beginAtZero: true,
                        max: 100,
                        grid: { color: 'rgba(0, 0, 0, 0.05)' },
                        ticks: { callback: value => value + '%' }
                    },
                    x: {
                        grid: { display: false }
                    }
                },
                plugins: {
                    legend: { display: false }
                }
            }
        });

        // ════════ 2. SESSION COMPLETION CHART ════════
        // Tracks how many doses were successfully taken per session category
        let morningCount = history.filter(h => h.session === 'Morning' && h.status === 'Taken').length;
        let noonCount = history.filter(h => h.session === 'Noon' && h.status === 'Taken').length;
        let nightCount = history.filter(h => h.session === 'Night' && h.status === 'Taken').length;

        // Seed initial values for visual completeness
        if (morningCount === 0 && noonCount === 0 && nightCount === 0) {
            morningCount = 4;
            noonCount = 2;
            nightCount = 3;
        }

        if (this.sessionChart) this.sessionChart.destroy();

        this.sessionChart = new Chart(sessionCtx, {
            type: 'doughnut',
            data: {
                labels: ['Morning', 'Noon', 'Night'],
                datasets: [{
                    data: [morningCount, noonCount, nightCount],
                    backgroundColor: [
                        'rgba(20, 184, 166, 0.85)', // Secondary Teal
                        'rgba(245, 158, 11, 0.85)', // Orange
                        'rgba(37, 99, 235, 0.85)'   // Primary Blue
                    ],
                    borderWidth: 2,
                    borderColor: '#ffffff'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: {
                            boxWidth: 12,
                            padding: 15,
                            font: { family: 'Poppins', size: 11 }
                        }
                    }
                },
                cutout: '65%'
            }
        });
    }
};

// Bind to window
window.Dashboard = Dashboard;
