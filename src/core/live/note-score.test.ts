import { describe, expect, it } from 'vitest'
import { comboFeverRate, comboRate } from './constants'
import { NoteScoreInput, noteScore } from './note-score'

const perfect = { judgment: 0, totallyPerfect: false }
const locked = { judgment: 0, totallyPerfect: true }

function note(input: Partial<NoteScoreInput> = {}): NoteScoreInput {
    return {
        status: 100000,
        ...perfect,
        comboBefore: 0,
        groupMatch: true,
        attributeMatch: true,
        isSwing: false,
        psu: 0,
        comboFever: [],
        spark: 0,
        bonusRate: 1,
        tapScoreOff: false,
        ...input,
    }
}

describe('noteScore', () => {
    it('floors a Perfect: 100000 × 1.25 × 1.1 × 1.1 / 100', () => {
        expect(noteScore(note())).toBe(1512)
    })

    it('uses 1.35 for a real Perfect under Perfect Lock', () => {
        expect(noteScore(note(locked))).toBe(1633)
    })

    it('multiplies a hold by the rates of both ends', () => {
        expect(noteScore(note({ ...locked, press: locked }))).toBe(2205)
        expect(noteScore(note({ ...locked, press: perfect }))).toBe(2041)
    })

    it('halves swing notes', () => {
        expect(noteScore(note({ isSwing: true }))).toBe(756)
    })

    it('scores the combo rate of the combo before the note plus one', () => {
        expect(noteScore(note({ comboBefore: 49 }))).toBe(1512)
        expect(noteScore(note({ comboBefore: 50 }))).toBe(1663) // floor(100000 × 1.25 × 1.1 × 1.21 / 100)
    })

    it('adds Perfect Score Up to Perfects only, at most 100,000', () => {
        expect(noteScore(note({ psu: 160000 }))).toBe(1512 + 100000)
        expect(noteScore(note({ judgment: 1, psu: 2000 }))).toBe(1331) // floor(100000 × 1.1 × 1.21 / 100)
    })

    it("adds Combo Fever's bonus at the combo before the note, rounded up", () => {
        // two Combo Fevers of 33 at combo 110: ceil(33 × 2.25 + 33 × 2.25) = ceil(148.5) = 149;
        // the tap is floor(100000 × 1.25 × 1.15 × 1.1 × 1.1 / 100) = 1739
        expect(noteScore(note({ comboBefore: 110, comboFever: [33, 33] }))).toBe(1739 + 149)
    })

    it('rounds up the whole note times the bonus rate', () => {
        expect(noteScore(note({ psu: 2000, bonusRate: 1.1 }))).toBe(Math.ceil((1512 + 2000) * 1.1))
    })

    it('scores no tap for the −100% what-if, but keeps the skill bonuses', () => {
        expect(noteScore(note({ psu: 2000, spark: 50, tapScoreOff: true }))).toBe(2050)
    })
})

describe('combo rates', () => {
    it("follow the game's tables", () => {
        expect([1, 50, 51, 101, 201, 401, 601, 801].map(comboRate)).toEqual([
            1, 1, 1.1, 1.15, 1.2, 1.25, 1.3, 1.35,
        ])
        expect([0, 9, 10, 109, 110, 219, 220, 500].map(comboFeverRate)).toEqual([
            1, 1, 1.1, 2, 2.25, 9, 10, 10,
        ])
    })
})
