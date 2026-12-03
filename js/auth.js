/**
 * Smart Medicine Management System - Role Login (Patient / Caretaker)
 *
 * DEMO ONLY: roles, profile and PIN live in this browser's localStorage.
 * This is a convenience gate, not real security. Swap for Firebase Auth
 * (or similar) before real patients use it.
 *
 * Each role has its own "logged in" flag so the patient screen and the
 * caretaker dashboard can both be open side by side on one demo device.
 */

const Auth = {
    PROFILE_KEY: 'smartmed_profile',
    ROLE_PREFIX: 'smartmed_logged_in_',
    LAST_ROLE_KEY: 'smartmed_last_role',

    DEFAULT_PROFILE: {
        patientName: 'Meenakshi Paati',
        caretakerName: 'Caretaker',
        caretakerPin: '1234',
        repeatMinutes: 5,        // patient alarm repeats every N minutes until taken
        missedAfterMinutes: 30,  // caretaker gets a MISSED alert after N minutes
        voice: true,             // speak prompts and alarms on the patient screen
        language: 'ta'           // patient screen language, see js/i18n.js
    },

    getProfile() {
        try {
            const raw = localStorage.getItem(this.PROFILE_KEY);
            return raw ? { ...this.DEFAULT_PROFILE, ...JSON.parse(raw) } : { ...this.DEFAULT_PROFILE };
        } catch (e) {
            return { ...this.DEFAULT_PROFILE };
        }
    },

    saveProfile(profile) {
        try {
            localStorage.setItem(this.PROFILE_KEY, JSON.stringify(profile));
            if (window.CloudSync) CloudSync.onLocalProfile(profile);
        } catch (e) {
            console.error('Could not save profile', e);
        }
    },

    isLoggedIn(role) {
        try {
            return localStorage.getItem(this.ROLE_PREFIX + role) === '1';
        } catch (e) {
            return false;
        }
    },

    login(role) {
        try {
            localStorage.setItem(this.ROLE_PREFIX + role, '1');
            localStorage.setItem(this.LAST_ROLE_KEY, role);
        } catch (e) { /* ignore */ }
    },

    logout(role) {
        try {
            localStorage.removeItem(this.ROLE_PREFIX + role);
            localStorage.removeItem(this.LAST_ROLE_KEY);
        } catch (e) { /* ignore */ }
        window.location.href = 'index.html';
    },

    checkPin(pin) {
        return String(pin).trim() === String(this.getProfile().caretakerPin);
    },

    /** Call at the top of a protected page. Sends the user back to login if needed. */
    require(role) {
        if (!this.isLoggedIn(role)) {
            window.location.replace('index.html?role=' + encodeURIComponent(role));
        }
    }
};

window.Auth = Auth;
