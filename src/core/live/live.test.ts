import { beforeAll, describe, expect, it } from 'vitest'
import { charts } from '../../database'
import { loadSiteDatabase } from '../../test/database'
import {
    allPerfect,
    fakeCard,
    fakeChart,
    input,
    member,
    scripted,
    skillCard,
    taps,
    teamOf,
} from '../../test/fixtures'
import { Context } from './Context'
import { Live } from './Live'
import { noteScore, NoteScoreInput } from './note-score'

const CARD = 900001
const TEAM_POINTS = 9 * 11000 // nine of the fake card: 10,000 Pure + 1,000 bond each

beforeAll(() => {
    loadSiteDatabase()
    fakeCard(CARD)
})

function tap(comboBefore: number, changes: Partial<NoteScoreInput> = {}) {
    return noteScore({
        status: TEAM_POINTS,
        judgment: 0,
        totallyPerfect: false,
        comboBefore,
        groupMatch: true,
        attributeMatch: true,
        isSwing: false,
        psu: 0,
        comboFever: [],
        spark: 0,
        bonusRate: 1,
        tapScoreOff: false,
        ...changes,
    })
}

function play(chartId: string, changes = {}, options = {}) {
    return new Live(
        new Context(
            input(
                teamOf(() => member(CARD)),
                chartId,
                changes
            ),
            options
        )
    ).play()
}

describe('a live without skills', () => {
    it('scores the sum of the floored notes', () => {
        const chart = fakeChart('three-taps', taps(3))
        expect(play(chart).score).toBe(tap(0) + tap(1) + tap(2))
    })

    it('scores a hold by the rates of both ends', () => {
        const chart = fakeChart('one-hold', [{ startTime: 1, endTime: 2 }])
        expect(play(chart).score).toBe(tap(0, { press: { judgment: 0, totallyPerfect: false } }))
    })

    it('lets notes due together appear on consecutive frames', () => {
        const chart = fakeChart('together', [
            { startTime: 2, endTime: 2, position: 0 },
            { startTime: 2, endTime: 2, position: 8 },
        ])
        // Both are due at 2.0 - 0.6 - 0.1 = 1.3 s, frame ceil(1.3 × 60) = 78.
        const ctx = new Context(
            input(
                teamOf(() => member(CARD)),
                chart
            ),
            {}
        )
        expect(ctx.notes.map((note) => note.appearKey)).toEqual([78.25, 79.25])
    })

    it('puts events at their exact times in exact-times mode', () => {
        const chart = fakeChart('exact', taps(1, 2))
        const ctx = new Context(
            input(
                teamOf(() => member(CARD)),
                chart
            ),
            { exactTimes: true }
        )
        // judged 0.1 s before its chart time (2 s), and on screen for 0.6 s before that
        expect(ctx.notes[0].appearKey).toBeCloseTo(1.3, 12)
        expect(ctx.notes[0].hitKey).toBeCloseTo(1.9, 12)
    })

    it('misses every note in AFK mode, and the fifth Miss empties 9 stamina', () => {
        const chart = fakeChart('afk', taps(5))
        const result = play(chart, { mode: 'afk' })
        expect(result.score).toBe(0)
        expect(result.survivedNotes).toBe(4)
    })

    it('makes a star note judged Good explode for 2 stamina', () => {
        const chart = fakeChart(
            'stars',
            taps(5).map((note) => ({ ...note, isStar: true }))
        )
        const good = { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2 }
        expect(play(chart, { performance: allPerfect(good) }).survivedNotes).toBe(4)
    })

    it('breaks the combo on a star note judged Good', () => {
        const notes = taps(52).map((note, i) => (i === 50 ? { ...note, isStar: true } : note))
        const chart = fakeChart('combo-break', notes)
        const scores = [...Array(50).keys()].map((i) => tap(i))
        const good = tap(50, { judgment: 2 })
        // the 52nd note starts a new combo: rate 1 instead of 1.1
        expect(play(chart, { performance: allPerfect({ 51: 2 }) }).score).toBe(
            scores.reduce((a, b) => a + b) + good + tap(0)
        )
    })

    it('applies an overwrite to the note it names', () => {
        const chart = fakeChart('overwrite', taps(3))
        expect(play(chart, { performance: allPerfect({ 2: 4 }) }).score).toBe(tap(0) + tap(0))
    })

    it("breaks the combo on a hold's press judged Good", () => {
        // 50 Perfect taps, then a hold pressed Good and released Perfect
        // (notes.lua processHoldNote: combo.processHoldNote at the press)
        const notes = [...taps(50), { startTime: 51, endTime: 52 }]
        const chart = fakeChart('hold-press-good', notes)
        const perfectTaps = Object.fromEntries([...Array(50).keys()].map((i) => [i + 1, 0]))
        const performance = { ...allPerfect(perfectTaps), perfect: 0.5, great: 0.25, good: 0.25 }
        // draws: the coin flip, the hold's press (Good), its release (Perfect)
        const result = play(chart, { performance }, { random: scripted(0, 0.9, 0.1) })
        const taps50 = [...Array(50).keys()].map((i) => tap(i)).reduce((a, b) => a + b)
        const release = tap(0, { press: { judgment: 2, totallyPerfect: false } })
        expect(result.score).toBe(taps50 + release)
    })

    it("takes 1 stamina for a hold's press judged Bad", () => {
        const holds = [...Array(9).keys()].map((i) => ({
            startTime: 1 + 2 * i,
            endTime: 2 + 2 * i,
        }))
        const chart = fakeChart('hold-press-bad', holds)
        const performance = { ...allPerfect(), perfect: 0.5, bad: 0.5 }
        // each press Bad (0.9), each release Perfect (0.1): the ninth press empties 9 stamina
        const draws = [0, ...Array(9).fill([0.9, 0.1]).flat()]
        expect(play(chart, { performance }, { random: scripted(...draws) }).survivedNotes).toBe(8)
    })

    it('scores a tap judged Miss nothing, not even Combo Fever', () => {
        // an untouched note is missed (notes.lua processMissedNote): no score and no skill step
        const fever = skillCard(3, 1, 2300, 100, { duration: 10 })
        const chart = fakeChart('miss-fever', taps(2))
        const team = teamOf((i) => member(i === 0 ? fever : CARD))
        const result = new Live(
            new Context(input(team, chart, { performance: allPerfect({ 2: 4 }) }), {})
        ).play()
        expect(result.score).toBe(tap(0) + 100)
    })

    it('scores Greats on a Normal song as Perfects', () => {
        const chart = fakeChart('normal-greats', taps(3))
        const normal = charts.get(chart)
        if (normal) normal.difficulty = 2
        const result = play(chart, { performance: { ...allPerfect(), perfect: 0, great: 1 } })
        expect(result.score).toBe(tap(0) + tap(1) + tap(2))
    })

    it('judges a note 0.1 s before its chart time', () => {
        // note.lua: note.time = timing_sec - 0.1. A time-triggered Perfect Score Up starts at the 2 s
        // frame step and ends at about 3.02 s; a note charted at 3.05 s is judged at 2.95 s, inside it.
        const psu = skillCard(1, 2, 2201, 1000, { duration: 1 })
        const chart = fakeChart('timing-offset', [{ startTime: 3.05, endTime: 3.05 }])
        const team = teamOf((i) => member(i === 0 ? psu : CARD))
        const result = new Live(new Context(input(team, chart), {})).play()
        expect(result.score).toBe(tap(0) + 1000)
    })

    it('lets combo triggers see the combo a Miss broke, at that frame’s skill step', () => {
        // Every frame ends with a skill step (controller/base.lua), which sees the combo at 0
        // (trigger/base.lua: a falling target zeroes the count). A Score Up every 3 combo, 11 taps
        // 0.35 s apart (no note appears between the Miss and the next tap), the 5th missed: it fires
        // after notes 3, 8 and 11.
        const scorer = skillCard(4, 3, 11, 1000)
        const notes = [...Array(11).keys()].map((i) => ({
            startTime: 1 + 0.35 * i,
            endTime: 1 + 0.35 * i,
        }))
        const chart = fakeChart('combo-after-miss', notes)
        const team = teamOf((i) => member(i === 0 ? scorer : CARD))
        const result = new Live(
            new Context(input(team, chart, { performance: allPerfect({ 5: 4 }) }), {})
        ).play()
        const run = (n: number) => [...Array(n).keys()].map((i) => tap(i)).reduce((a, b) => a + b)
        expect(result.score).toBe(run(4) + run(6) + 3 * 1000)
    })

    it('lets score triggers see a note’s points from the next frame', () => {
        // The score is committed after each frame's skill step (controller/base.lua play), and score
        // triggers read the committed total (trigger/score.lua, model/score.lua). Taps judged in frames
        // 54 and 55: the Perfect Score Up first sees the first tap's points at the second tap's step,
        // after that tap has scored.
        const psu = skillCard(5, 100, 2201, 1000, { duration: 1 })
        const chart = fakeChart('score-commit', [
            { startTime: 1, endTime: 1 },
            { startTime: 1.01, endTime: 1.01 },
        ])
        const team = teamOf((i) => member(i === 0 ? psu : CARD))
        const result = new Live(new Context(input(team, chart), {})).play()
        expect(result.score).toBe(tap(0) + tap(1))
    })

    it("misses an unpressed hold at its head's miss line, not at its press", () => {
        // A press is never judged Miss (note.lua getTapAccuracy: "or bad"); an unpressed head misses once
        // it passes the miss line (note.lua _updateHold), like a tap. The 52nd note is a short hold drawn
        // Miss, pressed at 51.9 s, missed at 52.092 s; the tap judged at 52 s still has the 51 combo.
        const notes = [
            ...taps(51),
            { startTime: 52, endTime: 52.05 },
            { startTime: 52.1, endTime: 52.1 },
        ]
        const chart = fakeChart('hold-miss-line', notes)
        const result = play(chart, { performance: allPerfect({ 52: 4 }) })
        const first51 = [...Array(51).keys()].map((i) => tap(i)).reduce((a, b) => a + b)
        expect(result.score).toBe(first51 + tap(51))
    })

    it('misses an untouched tap 0.32 of its on-screen time after its beat', () => {
        // 51 Perfect taps; the 52nd (at 52 s) is missed at 52.192 s, after the 53rd (at 52.1 s) was
        // judged, which still scores at the 51-note combo
        const notes = [...taps(52), { startTime: 52.1, endTime: 52.1 }]
        const chart = fakeChart('late-miss', notes)
        const result = play(chart, { performance: allPerfect({ 52: 4 }) })
        const first51 = [...Array(51).keys()].map((i) => tap(i)).reduce((a, b) => a + b)
        expect(result.score).toBe(first51 + tap(51))
    })
})
