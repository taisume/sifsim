// The game's numbers for scoring a live, with where each comes from. Script paths are inside the game
// client (lovelive.exe); tables are in its databases.

// Judgment numbering: 0 Perfect, 1 Great, 2 Good, 3 Bad, 4 Miss.
export const PERFECT = 0
export const GREAT = 1
export const GOOD = 2
export const BAD = 3
export const MISS = 4

// Tap score per judgment (m_live/model/accuracy_bonus.lua accuracy_rates).
export const JUDGMENT_RATE = [1.25, 1.1, 1, 0.5, 0]

// A Perfect that was a Perfect before any Perfect Lock turned it, while a Perfect Lock runs
// (unit_skill_control_m.totally_perfect_bonus, used by accuracy_bonus.lua).
export const TOTALLY_PERFECT_RATE = 1.35

// The most Perfect Score Up adds to one note (unit_skill_control_m.perfect_bonus_fixed).
export const PSU_CAP = 100000

// The most Combo Fever adds to one note (unit_skill_control_m.combo_bonus_fixed: no real limit).
export const COMBO_FEVER_CAP = 2147483647

// The overheal tap bonus stops at +200% (unit_skill_control_m.max_heal_bonus, m_live/model/base_hp.lua).
export const HEAL_BONUS_CAP = 2

// Swing taps, swing tokens and swing holds (note effects 11-13) score half (live_note_score_factor_m).
export const SWING_FACTOR = 0.5

// Seconds a note is on screen for note speed settings 1-10 (common/const.lua NOTES_SPEED).
export const NOTE_SPEEDS = [1.8, 1.6, 1.45, 1.3, 1.15, 1, 0.9, 0.8, 0.7, 0.6]

// A note reaches the tap circle this long before its chart time, and appears its on-screen time
// before that (m_live/note.lua: note.time = timing_sec - timing_offset; m_live/model/notes.lua
// appear_time = timing_sec - notes_speed - 0.1).
export const TIMING_OFFSET = 0.1

// Frames a second: the live and its skills advance once per frame. The game's frame is the device's;
// this is a 60 fps device.
export const FRAME_RATE = 60

// Stamina lost (m_live/note.lua score damage_values; a star note that explodes: m_live/model/star_icon.lua).
export const BAD_DAMAGE = 1
export const MISS_DAMAGE = 2
export const STAR_DAMAGE = 2

// Bond of an idolized card at its maximum, by rarity id (unit_rarity_m.after_love_max).
export const MAX_BOND: Record<number, number> = { 1: 50, 2: 200, 3: 500, 4: 1000, 5: 750 }

// The combo rate a note scores at, given the combo before it plus one. The game sets the rate when the
// combo reaches 50, 100, 200, 400, 600 and 800 and scores a note before counting it
// (live_combo_m, m_live/model/base_combo.lua); this gives the same rate for every note.
export function comboRate(combo: number) {
    return combo <= 50
        ? 1
        : combo <= 100
        ? 1.1
        : combo <= 200
        ? 1.15
        : combo <= 400
        ? 1.2
        : combo <= 600
        ? 1.25
        : combo <= 800
        ? 1.3
        : 1.35
}

// Combo Fever's multiplier at the combo before the note: the last row of pattern 2 at or below it, none
// below 10 (unit_skill_combo_pattern_m; every Combo Fever skill and accessory uses pattern 2;
// m_live/model/skill_effect/combo_bonus.lua getBonusValue).
const COMBO_FEVER_RATES = [
    1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.25, 2.5, 2.75, 3, 3.5, 4, 5, 6, 7, 8, 9, 10,
]

export function comboFeverRate(comboBefore: number) {
    const row = Math.floor(comboBefore / 10)
    return row < 1 ? 1 : COMBO_FEVER_RATES[Math.min(row, COMBO_FEVER_RATES.length) - 1]
}

// The tap bonus per overheal heart, by the team's total stamina (9 to 63).
const HEART_BONUS = [
    0.0026, 0.0029, 0.0031, 0.0034, 0.0037, 0.004, 0.0043, 0.0046, 0.0049, 0.0051, 0.0059, 0.0063,
    0.0066, 0.007, 0.0073, 0.0077, 0.008, 0.0084, 0.0088, 0.0091, 0.0095, 0.0099, 0.0102, 0.0106,
    0.011, 0.0114, 0.0118, 0.0121, 0.0176, 0.0183, 0.019, 0.0197, 0.0204, 0.0211, 0.0218, 0.0225,
    0.0233, 0.0264, 0.0273, 0.0282, 0.0291, 0.03, 0.0309, 0.0319, 0.0328, 0.0338, 0.0347, 0.0357,
    0.0367, 0.0377, 0.0387, 0.0398, 0.0408, 0.0419, 0.0429,
]

export function heartBonus(maxHp: number) {
    const bonus = HEART_BONUS[maxHp - 9]
    if (bonus === undefined) throw `Unknown heart bonus for ${maxHp}`
    return bonus
}
