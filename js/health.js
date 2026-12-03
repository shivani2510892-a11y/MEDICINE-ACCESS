/**
 * Smart Medicine Management System - Health conditions & medicine priority
 *
 * Each medicine has a `purpose` (what it is for). It is guessed from the
 * medicine name so the caretaker does not have to sort anything, and can be
 * changed in the medicine form.
 *
 * Medicines for a long-term condition (sugar, BP, thyroid, heart…) are
 * "important": they come first in each session, are marked on the patient
 * screen, and a missed one alerts the caretaker sooner.
 *
 * Age, eyesight and hearing set sensible defaults for the patient screen.
 *
 * The name list is a convenience, not medical advice: the caretaker's choice
 * in the medicine form always wins.
 */

const Health = {
    /** Conditions a patient or caretaker can tick. `essential` = its medicines are important. */
    CONDITIONS: [
        { key: 'diabetes', label: 'Sugar / Diabetes', icon: 'fa-droplet', essential: true },
        { key: 'bp', label: 'Blood pressure', icon: 'fa-gauge-high', essential: true },
        { key: 'thyroid', label: 'Thyroid', icon: 'fa-shield-heart', essential: true },
        { key: 'heart', label: 'Heart', icon: 'fa-heart-pulse', essential: true },
        { key: 'cholesterol', label: 'Cholesterol', icon: 'fa-vial', essential: true },
        { key: 'asthma', label: 'Asthma / Breathing', icon: 'fa-lungs', essential: true },
        { key: 'kidney', label: 'Kidney', icon: 'fa-filter', essential: true }
    ],

    /** Extra purposes for medicines only. */
    OTHER_PURPOSES: [
        { key: 'general', label: 'General health / vitamins', icon: 'fa-leaf', essential: false },
        { key: 'other', label: 'Other', icon: 'fa-capsules', essential: false }
    ],

    /** Common generic and Indian brand names, lower case. Matched as whole words or prefixes. */
    NAMES: {
        diabetes: ['metformin', 'glycomet', 'glimepiride', 'amaryl', 'gliclazide', 'glizid', 'glipizide',
            'sitagliptin', 'januvia', 'janumet', 'vildagliptin', 'galvus', 'teneligliptin', 'tenepride',
            'dapagliflozin', 'forxiga', 'empagliflozin', 'jardiance', 'pioglitazone', 'voglibose',
            'acarbose', 'insulin', 'lantus', 'mixtard', 'novomix', 'huminsulin'],
        bp: ['amlodipine', 'amlong', 'stamlo', 'telmisartan', 'telma', 'losartan', 'losar', 'olmesartan',
            'atenolol', 'aten', 'metoprolol', 'metolar', 'ramipril', 'cardace', 'enalapril', 'cilnidipine',
            'cilacar', 'nifedipine', 'hydrochlorothiazide', 'chlorthalidone', 'bisoprolol', 'nebivolol'],
        thyroid: ['levothyroxine', 'thyroxine', 'thyronorm', 'eltroxin', 'thyrox', 'carbimazole',
            'methimazole', 'neomercazole'],
        heart: ['aspirin', 'ecosprin', 'clopidogrel', 'clopilet', 'ticagrelor', 'brilinta', 'warfarin',
            'acitrom', 'apixaban', 'rivaroxaban', 'digoxin', 'isosorbide', 'sorbitrate', 'nitroglycerin',
            'ranolazine', 'ivabradine'],
        cholesterol: ['atorvastatin', 'atorva', 'rosuvastatin', 'rosuvas', 'simvastatin', 'fenofibrate',
            'ezetimibe'],
        asthma: ['salbutamol', 'asthalin', 'montelukast', 'montair', 'theophylline', 'deriphyllin',
            'budesonide', 'formoterol', 'foracort', 'levosalbutamol', 'doxofylline'],
        kidney: ['sevelamer', 'calcitriol', 'sodium bicarbonate', 'febuxostat', 'allopurinol'],
        general: ['calcium', 'shelcal', 'vitamin', 'multivitamin', 'b12', 'becosules', 'b complex',
            'zinc', 'iron', 'folic', 'omega', 'fish oil', 'supradyn', 'revital', 'limcee', 'neurobion']
    },

    allPurposes() {
        return [...this.CONDITIONS, ...this.OTHER_PURPOSES];
    },

    info(key) {
        return this.allPurposes().find(p => p.key === key) || this.OTHER_PURPOSES[1];
    },

    /** Best guess of what a medicine is for, from its name. */
    guessPurpose(name) {
        const n = String(name || '').toLowerCase();
        for (const [purpose, names] of Object.entries(this.NAMES)) {
            if (names.some(word => new RegExp(`(^|[^a-z])${word}`).test(n))) return purpose;
        }
        return 'other';
    },

    isEssential(med) {
        return this.info(med.purpose).essential === true;
    },

    /**
     * Lower comes first: important medicines for a condition the patient has,
     * then other important ones, then others, then vitamins.
     */
    rank(med, profile) {
        const essential = this.isEssential(med);
        const theirs = essential && (profile?.conditions || []).includes(med.purpose);
        if (theirs) return 0;
        if (essential) return 1;
        if (med.purpose === 'general') return 3;
        return 2;
    },

    /** Session order: important first, then before-food first, then sleeve number. */
    compare(a, b, profile) {
        return this.rank(a, profile) - this.rank(b, profile) ||
            Number(!a.beforeFood) - Number(!b.beforeFood) ||
            (a.slot || 0) - (b.slot || 0);
    },

    /**
     * Patient screen settings from age, eyesight and hearing.
     *  textScale   bigger text for older or low-vision patients
     *  speechRate  slower speech for older patients
     *  flash       colour flashing alarm (weak hearing / deaf)
     *  touchMode   "touch any sleeve to the phone" flow (blind)
     *  repeatMinutes  suggested alarm repeat
     */
    screenNeeds(profile) {
        const age = Number(profile?.age) || 0;
        const vision = profile?.vision || 'good';
        const hearing = profile?.hearing || 'good';

        let textScale = 1;
        if (age >= 70) textScale = 1.1;
        if (age >= 80) textScale = 1.2;
        if (vision === 'weak') textScale = Math.max(textScale, 1.35);

        let speechRate = 0.85;
        if (age >= 80 || vision !== 'good') speechRate = 0.75;

        return {
            textScale,
            speechRate,
            highContrast: vision === 'weak',
            touchMode: vision === 'blind',
            flash: hearing !== 'good',
            voice: hearing !== 'deaf',
            repeatMinutes: age >= 80 || hearing !== 'good' ? 3 : 5,
            missedAfterMinutes: 30
        };
    }
};

window.Health = Health;
