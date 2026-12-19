import { beforeAll, describe, expect, it } from 'vitest'
import { game } from '../../database'
import { loadSiteDatabase } from '../../test/database'
import {
    fakeAccessory,
    fakeCard,
    fakeChart,
    input,
    member,
    scripted,
    skillCard,
    taps,
    teamWith,
} from '../../test/fixtures'
import { Member } from '../Team'
import { Context } from './Context'
import { Live } from './Live'

const PLAIN = 900001
const NOTE = 3
const SCORE = 11
const SRU = 2000
const REPEAT = 2100
const AMP = 2500
const SPARK = 2800

beforeAll(() => {
    loadSiteDatabase()
    fakeCard(PLAIN)
})

// By default amps start before the other skills (the coin flip comes up "boost first").
function live(members: Record<number, Member>, notes: number, random = scripted(0)) {
    const chart = fakeChart(`boost-repeat-${notes}`, taps(notes))
    return new Live(new Context(input(teamWith(PLAIN, members), chart), { trace: true, random }))
}

const leveledScore = (every: number) => skillCard(NOTE, every, SCORE, 100)

const starts = (l: Live, member: number) =>
    l.trace.filter((t) => t.event === 'start' && t.member === member).map((t) => t.value)

describe('an accessory boosted once', () => {
    it('keeps its boosted duration on later starts without a boost', () => {
        // skill.lua activate resets the card's duration, not the accessory's; only a boost writes the
        // accessory's (applyBoost), and the countdown reads it (updateRemainingTime). The amp fires once,
        // after the first note; the wearer's time trigger (every 2 s) fires at 2 s with the boost: 3 s.
        // At 7 s, with no boost, it still lasts 3 s, so the next start is at 12 s, not 10 s.
        const amp = skillCard(4, 1, AMP, 1)
        game.cards[amp] = { limit: [1] }
        const wearerCard = skillCard(1, 2, SCORE, 0, { chance: 0 })
        const timed = fakeAccessory('900905', {
            character: 0,
            stats: [[0, 0, 0]],
            skill: {
                trigger: { chances: [100, 100], values: [0, 0] },
                effect: { type: 2201, durations: [1, 3], values: [10, 10] },
            },
        })
        const wearer = { ...member(wearerCard), accessory: { id: timed, level: 1 } }
        const chart = fakeChart('sticky-duration', [
            { startTime: 0.9, endTime: 0.9 },
            { startTime: 15, endTime: 15 },
        ])
        const team = teamWith(PLAIN, { 8: member(amp), 0: wearer })
        const l = new Live(new Context(input(team, chart), { trace: true, random: scripted(0) }))
        l.play()
        const keys = l.trace.filter((t) => t.event === 'start' && t.member === 0).map((t) => t.key)
        expect(keys.slice(0, 3)).toEqual([120.5, 420.5, 720.5])
    })
})

describe('Skill Level Boost', () => {
    it('is used by the next skill to start, from an earlier frame', () => {
        const amp = skillCard(NOTE, 2, AMP, 2)
        const score = leveledScore(3)
        const l = live({ 8: member(amp), 0: member(score) }, 3)
        l.play()
        expect(starts(l, 0)).toEqual([2]) // the boost made at note 2's appearance, two levels
    })

    it('is never used in the frame it was made', () => {
        const amp = skillCard(NOTE, 1, AMP, 2)
        const score = leveledScore(1)
        const l = live({ 8: member(amp), 0: member(score) }, 1)
        l.play()
        expect(starts(l, 0)).toEqual([0])
    })

    it('blocks a second amp in the frame of the first', () => {
        const amp = skillCard(NOTE, 1, AMP, 1)
        const l = live({ 8: member(amp), 7: member(amp) }, 1)
        l.play()
        expect(l.trace.filter((t) => t.event === 'blocked').map((t) => t.member)).toEqual([7])
    })

    it('waits for the next skill when one is blocked', () => {
        const sru = skillCard(NOTE, 1, SRU, 10, { duration: 10 })
        const secondSru = skillCard(NOTE, 3, SRU, 10, { duration: 10 })
        const amp = skillCard(NOTE, 2, AMP, 1)
        const score = leveledScore(4)
        game.cards[sru] = { limit: [1] }
        game.cards[amp] = { limit: [1] }
        const l = live(
            { 8: member(sru), 7: member(amp), 6: member(secondSru), 0: member(score) },
            4
        )
        l.play()
        expect(l.trace.filter((t) => t.event === 'blocked').map((t) => t.member)).toEqual([6])
        expect(starts(l, 0)).toEqual([1]) // the blocked Skill Rate Up left the boost waiting
    })
})

describe('Repeat', () => {
    it('copies the first skill that started in the latest frame with a start', () => {
        const first = skillCard(NOTE, 1, SCORE, 100)
        const second = skillCard(NOTE, 1, SCORE, 7)
        const repeat = skillCard(NOTE, 2, REPEAT, 0)
        const l = live({ 8: member(first), 7: member(second), 0: member(repeat) }, 2)
        l.play()
        const copies = l.trace.filter((t) => t.event === 'copy' && t.member === 0)
        expect(copies.map((t) => t.value)).toEqual([100])
    })

    it('forgets it after it was copied in a later frame', () => {
        const once = skillCard(NOTE, 1, SCORE, 100)
        game.cards[once] = { limit: [1] }
        const repeatA = skillCard(NOTE, 2, REPEAT, 0)
        const repeatB = skillCard(NOTE, 3, REPEAT, 0)
        const l = live({ 8: member(once), 1: member(repeatA), 0: member(repeatB) }, 3)
        l.play()
        expect(l.trace.filter((t) => t.event === 'copy').map((t) => t.member)).toEqual([1])
        expect(l.trace.filter((t) => t.event === 'blocked').map((t) => t.member)).toEqual([0])
    })

    it('uses up a waiting boost when it copies', () => {
        // The other skills start before amps: at note 2 the score skill is the first on the stack
        // and the amp's boost waits; the repeater copies the score skill at note 3 and wastes the boost.
        const twice = skillCard(NOTE, 1, SCORE, 100)
        game.cards[twice] = { limit: [2] }
        const amp = skillCard(NOTE, 2, AMP, 1)
        game.cards[amp] = { limit: [1] }
        const repeat = skillCard(NOTE, 3, REPEAT, 0)
        const later = leveledScore(4)
        const others = () => scripted(0.9)
        const withRepeat = live(
            { 8: member(twice), 7: member(amp), 1: member(repeat), 0: member(later) },
            4,
            others()
        )
        withRepeat.play()
        expect(starts(withRepeat, 0)).toEqual([0])
        const without = live({ 8: member(twice), 7: member(amp), 0: member(later) }, 4, others())
        without.play()
        expect(starts(without, 0)).toEqual([1])
    })
})

describe('Charge Spark', () => {
    it('counts repeats on its own and adds its value times that count', () => {
        const source = skillCard(NOTE, 1, SCORE, 100)
        const repeat = skillCard(NOTE, 1, REPEAT, 0)
        const wearerCard = skillCard(NOTE, 1, SCORE, 1, { chance: 0 })
        const spark = fakeAccessory('900902', {
            character: 0,
            stats: [[0, 0, 0]],
            skill: {
                trigger: { chances: [100], values: [2] },
                effect: { type: SPARK, durations: [1], values: [10] },
            },
        })
        game.accessories[spark] = { spark: { counts: REPEAT, every: [2], limit: [12] } }
        const wearer = { ...member(wearerCard), accessory: { id: spark, level: 1 } }
        const l = live({ 8: member(source), 1: member(repeat), 0: wearer }, 3)
        l.play()
        // repeats at notes 1 and 2 ready it; at note 3 it fires: 10 × 2
        const sparkStart = l.trace.find((t) => t.event === 'start' && t.effect === SPARK)
        expect(sparkStart?.value).toBe(20)
        expect(sparkStart?.key).toBe(138.5)
    })

    it("restarts a repeater's own Charge Spark count each time she copies", () => {
        // Every copy runs Skill.create for the repeater, which gives her accessory a new counter
        // (skill.lua: accessorySkill.trigger = AccessoryTrigger.getInstance); the accessory rolls only
        // when that newest counter is ready. She repeats at notes 1 and 2 and fails at note 3: her
        // newest counter (from note 2) has counted 1 Repeat, not 2, so the Charge Spark does not roll.
        const spark = fakeAccessory('900906', {
            character: 0,
            stats: [[0, 0, 0]],
            skill: {
                trigger: { chances: [100], values: [2] },
                effect: { type: SPARK, durations: [1], values: [10] },
            },
        })
        game.accessories[spark] = { spark: { counts: REPEAT, every: [2], limit: [12] } }
        const source = skillCard(NOTE, 1, SCORE, 100)
        const repeat = skillCard(NOTE, 1, REPEAT, 0, { chance: 50 })
        const wearer = { ...member(repeat), accessory: { id: spark, level: 1 } }
        // the coin flip, then per note the source's roll and the repeater's: 0 succeeds, 0.99 fails
        const l = live({ 8: member(source), 0: wearer }, 3, scripted(0, 0, 0, 0, 0, 0, 0.99))
        l.play()
        expect(l.trace.filter((t) => t.event === 'copy').length).toBe(2)
        expect(l.trace.some((t) => t.event === 'start' && t.effect === SPARK)).toBe(false)
    })

    it("gives a repeater's copy of a Charge Spark nothing, even if she wears one herself", () => {
        // The copy looks its count up under the repeater's own position, where no Charge Spark keeps
        // one (skill_effect/spark.lua: activation_context.position or skill.position; an accessory's
        // count is kept under its own position, character.position + 10000: skill.lua).
        const sparkSkill = {
            character: 0,
            stats: [[0, 0, 0]],
            skill: {
                trigger: { chances: [100], values: [2] },
                effect: { type: SPARK, durations: [5], values: [10] },
            },
        }
        const sparkA = fakeAccessory('900903', sparkSkill)
        const sparkB = fakeAccessory('900904', sparkSkill)
        for (const id of [sparkA, sparkB]) {
            game.accessories[id] = { spark: { counts: REPEAT, every: [2], limit: [12] } }
        }
        const source = skillCard(NOTE, 1, SCORE, 100)
        const repeat = skillCard(NOTE, 1, REPEAT, 0)
        const wearerCard = skillCard(NOTE, 1, SCORE, 1, { chance: 0 })
        const l = live(
            {
                8: { ...member(wearerCard), accessory: { id: sparkA, level: 1 } },
                1: { ...member(repeat), accessory: { id: sparkB, level: 1 } },
                0: member(source),
            },
            3
        )
        l.play()
        // at note 3 the wearer's Charge Spark (10 × 2) is the first skill of its frame; the repeater
        // copies it then
        const copy = l.trace.find((t) => t.event === 'copy' && t.effect === SPARK)
        expect(copy?.key).toBe(138.5)
        expect(copy?.value).toBe(0)
    })
})
