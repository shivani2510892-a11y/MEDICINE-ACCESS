/**
 * Important medicines and patient screen settings (js/health.js).
 *
 * Run: node --test test/health.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ctx = vm.createContext({});
vm.runInContext('globalThis.window = globalThis;', ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'health.js'), 'utf8'), ctx);
const Health = vm.runInContext('Health', ctx);

test('purpose is guessed from generic and Indian brand names', () => {
    assert.equal(Health.guessPurpose('Metformin 500'), 'diabetes');
    assert.equal(Health.guessPurpose('Glycomet GP 1'), 'diabetes');
    assert.equal(Health.guessPurpose('Telma 40'), 'bp');
    assert.equal(Health.guessPurpose('Thyronorm 50mcg'), 'thyroid');
    assert.equal(Health.guessPurpose('Ecosprin 75'), 'heart');
    assert.equal(Health.guessPurpose('Shelcal 500'), 'general');
    assert.equal(Health.guessPurpose('Paracetamol'), 'other');
    assert.equal(Health.guessPurpose('Ratenolol'), 'other', 'matches whole words, not the middle of a name');
});

test('session order: their condition first, then other important, then others, vitamins last', () => {
    const profile = { conditions: ['diabetes'] };
    const meds = [
        { name: 'Calcium', purpose: 'general', beforeFood: true, slot: 1 },
        { name: 'Paracetamol', purpose: 'other', beforeFood: true, slot: 2 },
        { name: 'Amlodipine', purpose: 'bp', beforeFood: false, slot: 3 },
        { name: 'Metformin', purpose: 'diabetes', beforeFood: false, slot: 4 }
    ];
    const order = [...meds].sort((a, b) => Health.compare(a, b, profile)).map(m => m.name);
    assert.deepEqual(order, ['Metformin', 'Amlodipine', 'Paracetamol', 'Calcium']);
});

test('age, eyesight and hearing set the patient screen', () => {
    const plain = Health.screenNeeds({ age: 60 });
    assert.equal(plain.textScale, 1);
    assert.equal(plain.touchMode, false);
    assert.equal(plain.flash, false);

    const old = Health.screenNeeds({ age: 85 });
    assert.ok(old.textScale > 1 && old.speechRate < 0.85 && old.repeatMinutes === 3);

    const weak = Health.screenNeeds({ age: 70, vision: 'weak' });
    assert.equal(weak.highContrast, true);
    assert.ok(weak.textScale >= 1.35);

    const blind = Health.screenNeeds({ vision: 'blind' });
    assert.equal(blind.touchMode, true);
    assert.equal(blind.voice, true);

    const deaf = Health.screenNeeds({ hearing: 'deaf' });
    assert.equal(deaf.flash, true);
    assert.equal(deaf.voice, false);
});
