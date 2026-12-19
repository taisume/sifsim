/* eslint-disable @typescript-eslint/no-non-null-assertion */

import { beforeAll, describe, expect, it } from 'vitest'
import { game } from '../../database'
import { Card } from '../../database/Card'
import { loadSiteDatabase } from '../../test/database'
import {
    allPerfect,
    fakeAccessory,
    fakeCard,
    fakeChart,
    input,
    member,
    scripted,
    taps,
    teamOf,
} from '../../test/fixtures'
import { Member } from '../Team'
import { Context, SimulationInput, SimulationOptions } from './Context'
import { Live } from './Live'

const PLAIN = 900001
const SCORE = 11
const HEAL = 9
const AMP = 2500

beforeAll(() => {
    loadSiteDatabase()
    fakeCard(PLAIN)
})

let nextId = 900100

// A Pure μ's UR whose skill is `effect` on `trigger` (every `every`), at skill level 1.
function skillCard(
    trigger: number,
    every: number,
    effect: number,
    value: number,
    chance = 100,
    changes: Partial<Card> = {}
) {
    return fakeCard(nextId++, {
        skill: {
            trigger: { type: trigger, chances: [chance], values: [every] },
            effect: { type: effect, durations: [0], values: [value] },
        },
        ...changes,
    })
}

// Plain members, with the given ones at their indexes.
function team(members: Record<number, Member>) {
    return teamOf((i) => members[i] || member(PLAIN))
}

function live(
    teamMembers: Record<number, Member>,
    chartId: string,
    changes: Partial<SimulationInput> = {},
    options: SimulationOptions = {}
) {
    return new Live(
        new Context(input(team(teamMembers), chartId, changes), { trace: true, ...options })
    )
}

const starts = (l: Live) => l.trace.filter((t) => t.event === 'start').map((t) => t.member)

describe('activation', () => {
    it("rolls against the chance times Skill Rate Up's own multiplier, as the game keeps it", () => {
        // The game keeps Skill Rate Up as a multiplier (1.14) and rolls against chance × it
        // (trigger/base.lua estimateActivationRate). 50 × 1.14 is 56.99999999999999 in floating point, so
        // a roll of 57 fails; rebuilt from the percentage, 1 + 14 / 100 is a hair above 1.14.
        const sru = fakeCard(nextId++, {
            skill: {
                trigger: { type: 3, chances: [100], values: [1] },
                effect: { type: 2000, durations: [10], values: [14] },
            },
        })
        const card = skillCard(3, 2, SCORE, 100, 50)
        const chart = fakeChart('sru-multiplier', taps(2))
        // the coin flip, the Skill Rate Up's roll at the first note, the card's at the second: 57
        const l = live(
            { 8: member(sru), 0: member(card) },
            chart,
            {},
            { random: scripted(0, 0, 0.575) }
        )
        l.play()
        expect(starts(l)).not.toContain(0)
    })

    it('fails a 63% roll on 63 and passes it on 62', () => {
        const card = skillCard(3, 1, SCORE, 100, 63)
        const chart = fakeChart('one-note', taps(1))
        // the first draw is the live's coin flip, the second the roll
        const failed = live({ 0: member(card) }, chart, {}, { random: scripted(0, 0.63) })
        const passed = live({ 0: member(card) }, chart, {}, { random: scripted(0, 0.62) })
        expect(passed.play().score - failed.play().score).toBe(100)
    })

    it('lets no skill fire at Skill Chance Bonus −100%', () => {
        const card = skillCard(3, 1, SCORE, 100)
        const l = live({ 0: member(card) }, fakeChart('one-note-b', taps(1)), {
            skillChanceBonus: -1,
        })
        l.play()
        expect(starts(l)).toEqual([])
    })

    it('ignores a negative Skill Chance Bonus otherwise: it can only raise a chance', () => {
        const card = skillCard(3, 1, SCORE, 100, 50)
        const chart = fakeChart('one-note-c', taps(1))
        const plain = live({ 0: member(card) }, chart, {}, { random: scripted(0, 0.49) })
        const lowered = live(
            { 0: member(card) },
            chart,
            { skillChanceBonus: -0.5 },
            {
                random: scripted(0, 0.49),
            }
        )
        expect(lowered.play().score).toBe(plain.play().score)
    })

    it('starts amps before the other skills on one coin flip and after them on the other', () => {
        const amp = skillCard(3, 1, AMP, 1)
        const score = skillCard(3, 1, SCORE, 100)
        const chart = fakeChart('one-note-d', taps(1))
        const ampFirst = live(
            { 0: member(amp), 8: member(score) },
            chart,
            {},
            { random: scripted(0) }
        )
        ampFirst.play()
        const ampLast = live(
            { 0: member(amp), 8: member(score) },
            chart,
            {},
            { random: scripted(0.9) }
        )
        ampLast.play()
        expect(starts(ampFirst)).toEqual([0, 8])
        expect(starts(ampLast)).toEqual([8, 0])
    })

    it('starts the rightmost of the same kind first', () => {
        const a = skillCard(3, 1, SCORE, 100)
        const chart = fakeChart('one-note-e', taps(1))
        const l = live({ 2: member(a), 6: member(a) }, chart)
        l.play()
        expect(starts(l)).toEqual([6, 2])
    })

    it("rolls the accessory only when the card's own roll fails", () => {
        const card = skillCard(3, 1, SCORE, 100, 50)
        const accessory = fakeAccessory('900900', {
            character: 0,
            stats: [[0, 0, 0]],
            skill: {
                trigger: { chances: [100], values: [0] },
                effect: { type: SCORE, durations: [0], values: [7] },
            },
        })
        const chart = fakeChart('one-note-f', taps(1))
        const withAccessory = { 0: { ...member(card), accessory: { id: accessory, level: 1 } } }
        const cardWins = live(withAccessory, chart, {}, { random: scripted(0, 0.1) })
        const accessoryWins = live(withAccessory, chart, {}, { random: scripted(0, 0.9, 0.5) })
        const base = live({}, chart).play().score
        expect(cardWins.play().score - base).toBe(100)
        expect(accessoryWins.play().score - base).toBe(7)
    })
})

describe('triggers', () => {
    it('rolls a 10-second time trigger first on the step of frame 600', () => {
        const card = skillCard(1, 10, SCORE, 100)
        const l = live({ 0: member(card) }, fakeChart('long', taps(1, 20)))
        l.play()
        expect(l.trace.find((t) => t.event === 'start')?.key).toBe(600.5)
    })

    it('counts notes as they appear, also in AFK mode', () => {
        const card = skillCard(3, 2, SCORE, 100)
        const chart = fakeChart('four-notes', taps(4))
        const l = live({ 0: member(card) }, chart, { mode: 'afk' })
        l.play()
        // notes appear at 0.3, 1.3, 2.3 and 3.3 s: frames 18, 78, 138, 198
        expect(l.trace.filter((t) => t.event === 'start').map((t) => t.key)).toEqual([78.5, 198.5])
    })

    it('fires a score trigger every N points and stops at its limit', () => {
        const card = skillCard(5, 1000, SCORE, 1)
        game.cards[nextId - 1] = { limit: [2] }
        const l = live({ 0: member(card) }, fakeChart('score-trigger', taps(5)))
        l.play()
        expect(starts(l).length).toBe(2)
    })

    it('fires a Chain card at the skill step after every girl she names has used a skill', () => {
        // Chain card for girls 101 and 105 (album 1350's partners), as girl 102.
        const chain = skillCard(100, 0, SCORE, 1, 100, { character: 102, group: 2 })
        game.cards[nextId - 1] = { chain: [101, 105] }
        const chika = skillCard(3, 1, SCORE, 1, 100, { character: 101, group: 2 })
        const you = skillCard(3, 1, SCORE, 1, 100, { character: 105, group: 2 })
        const l = live(
            { 0: member(chain), 3: member(chika), 6: member(you) },
            fakeChart('chain', taps(1))
        )
        l.play()
        // Chika and You start at the note's appearance step (frame 18); that makes the Chain card ready,
        // and she is rolled at the next skill step, frame 19's.
        const chainStarts = l.trace.filter((t) => t.event === 'start' && t.member === 0)
        expect(chainStarts.map((t) => t.key)).toEqual([19.5])
    })

    it('never fires a Chain card whose girls are not all on the team', () => {
        const chain = skillCard(100, 0, SCORE, 1, 100, { character: 102, group: 2 })
        game.cards[nextId - 1] = { chain: [101, 105] }
        const chika = skillCard(3, 1, SCORE, 1, 100, { character: 101, group: 2 })
        const l = live({ 0: member(chain), 3: member(chika) }, fakeChart('chain-b', taps(3)))
        l.play()
        expect(starts(l).includes(0)).toBe(false)
    })
})

describe('instant effects', () => {
    it('rounds a Charm score skill up', () => {
        const card = skillCard(3, 1, SCORE, 501)
        const chart = fakeChart('one-note-g', taps(1))
        const base = live({}, chart).play().score
        const charmed = { 0: { ...member(card), sisNames: ['Charm'] } }
        expect(live(charmed, chart).play().score - base).toBe(1253)
    })

    it('scores 480 per stamina healed at full stamina with a Heal SI skill', () => {
        const card = skillCard(3, 1, HEAL, 3)
        const chart = fakeChart('one-note-h', taps(1))
        const base = live({}, chart).play().score
        const healer = { 0: { ...member(card), sisNames: ['Heal'] } }
        expect(live(healer, chart).play().score - base).toBe(3 * 480)
    })

    it('stops adding hearts at +200%', () => {
        // 9 stamina: 0.26% a heart, so 770 hearts reach the cap; heal 100 a note for 100 notes
        const card = skillCard(3, 1, HEAL, 100)
        const result = live({ 0: member(card) }, fakeChart('many', taps(100)), {
            performance: allPerfect(),
        }).play()
        expect(result.overhealHearts).toBe(Math.ceil(2 / 0.0026))
    })
})
