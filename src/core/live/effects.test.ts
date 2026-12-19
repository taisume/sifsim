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
import { exactClock, frameClock } from './clock'
import { Context, SimulationInput, SimulationOptions } from './Context'
import { Live } from './Live'
import { noteScore } from './note-score'
import { memberSkills, targetMembers } from './skill-data'

const PLAIN = 900001
const NOZOMI = 900002
const NICO = 900003
const PLOCK = 5
const SRU = 2000
const PSU = 2201
const CF = 2300
const SYNC = 2400
const PARAM = 2600
const NOTE = 3
const TIME = 1

beforeAll(() => {
    loadSiteDatabase()
    fakeCard(PLAIN)
    fakeCard(NOZOMI, { character: 7 })
    fakeCard(NICO, { character: 9, stats: [0, 20000, 0] })
})

function live(
    members: Record<number, Member>,
    chartId: string,
    changes: Partial<SimulationInput> = {},
    options: SimulationOptions = {}
) {
    return new Live(
        new Context(input(teamWith(PLAIN, members), chartId, changes), { trace: true, ...options })
    )
}

// One note's score at a given team status, combo 0, all matches.
function tapAt(status: number, totallyPerfect = false) {
    return noteScore({
        status,
        judgment: 0,
        totallyPerfect,
        comboBefore: 0,
        groupMatch: true,
        attributeMatch: true,
        isSwing: false,
        psu: 0,
        comboFever: [],
        spark: 0,
        bonusRate: 1,
        tapScoreOff: false,
    })
}

const events = (l: Live, event: string) =>
    l.trace.filter((t) => t.event === event).map((t) => [t.member, t.key])

describe('Skill Rate Up', () => {
    it('blocks a second one while one runs', () => {
        const sru = skillCard(NOTE, 1, SRU, 10, { duration: 5 })
        const l = live({ 0: member(sru), 8: member(sru) }, fakeChart('sru', taps(1)))
        l.play()
        expect(events(l, 'start').map(([m]) => m)).toEqual([8])
        expect(events(l, 'blocked').map(([m]) => m)).toEqual([0])
    })

    it('multiplies the chance of every later roll', () => {
        const sru = skillCard(NOTE, 1, SRU, 100, { duration: 5 })
        const card = skillCard(NOTE, 2, 11, 1, { chance: 50 })
        const chart = fakeChart('sru-b', taps(2))
        // draws: the coin flip, the Skill Rate Up's roll, then the 50% card's roll of 75
        const l = live(
            { 0: member(card), 8: member(sru) },
            chart,
            {},
            { random: scripted(0, 0, 0.75) }
        )
        l.play()
        // (the Skill Rate Up card fires again when its effect ends: the note that appeared meanwhile)
        expect(
            events(l, 'start')
                .map(([m]) => m)
                .slice(0, 2)
        ).toEqual([8, 0])
    })
})

describe('Param Up', () => {
    it('boosts only the members its targets name', () => {
        const param = skillCard(NOTE, 1, PARAM, 50, { duration: 10 })
        game.cards[param] = { targets: [[3, 7]] } // Nozomi only
        const nozomi = member(NOZOMI)
        const l = live(
            { 0: nozomi, 1: nozomi, 2: nozomi, 4: member(param) },
            fakeChart('param', taps(1))
        )
        expect(l.play().score).toBe(tapAt(99000 + 0.5 * 3 * 11000))
    })

    it('does not multiply hearts gained after it starts', () => {
        const param = skillCard(NOTE, 1, PARAM, 50, { duration: 10 })
        const healer = skillCard(NOTE, 1, 9, 18) // 18 stamina: two hearts on 9
        const l = live({ 0: member(healer), 8: member(param) }, fakeChart('param-b', taps(1)))
        // Param Up (rightmost) starts first, on the team's points without hearts
        expect(l.play().score).toBe(tapAt(99000 * (1 + 2 * 0.0026) + 0.5 * 99000))
    })

    it('starts a second one only if a member it names is not boosted yet', () => {
        const nozomiParam = skillCard(NOTE, 1, PARAM, 50, { duration: 10 })
        game.cards[nozomiParam] = { targets: [[3, 7]] }
        const everyone = skillCard(NOTE, 1, PARAM, 50, { duration: 10 })
        const nozomi = member(NOZOMI)
        const chart = fakeChart('param-c', taps(1))
        const second = live({ 0: nozomi, 8: member(nozomiParam), 7: member(everyone) }, chart)
        second.play()
        expect(events(second, 'start').map(([m]) => m)).toEqual([8, 7])

        const again = live({ 0: nozomi, 8: member(nozomiParam), 7: member(nozomiParam) }, chart)
        again.play()
        expect(events(again, 'blocked').map(([m]) => m)).toEqual([7])
    })
})

describe('Param Sync', () => {
    it("takes a named teammate's points, her Param Up included, and keeps her own Param Up", () => {
        const param = skillCard(NOTE, 1, PARAM, 50, { duration: 10 })
        const sync = skillCard(NOTE, 1, SYNC, 1, { duration: 10 })
        game.cards[sync] = { targets: [[10, 8]] } // BiBi: Nico only, in this team
        const l = live(
            { 0: member(sync), 2: member(NICO), 8: member(param) },
            fakeChart('sync', taps(1))
        )
        // base 8 × 11000 + 21000; Param Up +50% of everyone's; the Sync member (11000) takes Nico's
        // 31500, and her own Param Up boost stays (m_live/character.lua syncStatus)
        expect(l.play().score).toBe(tapAt(109000 + 54500 + (31500 - 11000)))
    })

    it('lets a Sync accessory copy anyone but its wearer', () => {
        const never = skillCard(NOTE, 1, 11, 1, { chance: 0 })
        const accessory = fakeAccessory('900901', {
            character: 0,
            stats: [[0, 0, 0]],
            skill: {
                trigger: { chances: [100], values: [0] },
                effect: { type: SYNC, durations: [5], values: [1] },
            },
        })
        const wearer = { ...member(never), accessory: { id: accessory, level: 1 } }
        const l = live(
            { 0: wearer },
            fakeChart('sync-b', taps(1)),
            {},
            { random: scripted(0, 0.9, 0, 0) }
        )
        l.play()
        const sync = l.trace.find((t) => t.event === 'sync')
        expect(sync?.effect).toBe(SYNC)
        expect(sync?.member).toBe(0)
        expect(sync?.value).toBe(1) // the first of members 1-8
    })
})

describe('timed effects', () => {
    it('end one frame step after their duration has passed, or exactly then with exact times', () => {
        expect(frameClock.effectEnd(18.5, 0.7)).toBe(61.5)
        expect(frameClock.effectEnd(60, 0.7)).toBe(102.5)
        expect(exactClock.effectEnd(0.3, 0.7)).toBeCloseTo(1, 12)
    })

    it('cover the notes of the frame they end in', () => {
        // Perfect Lock for 0.59 s, from the second note's appearance (0.36 s, frame 22's step): it ends in
        // frame 58's step, after that note is judged in frame 58 (0.96 s, 0.1 s before its chart time);
        // with exact times it ends just before it.
        const plock = skillCard(NOTE, 2, PLOCK, 0, { duration: 0.59 })
        const chart = fakeChart('cover', [
            { startTime: 1, endTime: 1 },
            { startTime: 1.06, endTime: 1.06 },
        ])
        expect(live({ 0: member(plock) }, chart).play().plockCoverage).toBe(1)
        expect(
            live({ 0: member(plock) }, chart, {}, { exactTimes: true }).play().plockCoverage
        ).toBe(0.5)
    })

    it("hold a time trigger's clock while the card's own effect runs", () => {
        const plock = skillCard(TIME, 2, PLOCK, 0, { duration: 3 })
        const l = live({ 0: member(plock) }, fakeChart('clock', taps(1, 20)))
        l.play()
        // first at frame 120; the effect ends in frame 301's step, which counts again: due at 420
        expect(
            events(l, 'start')
                .map(([, key]) => key)
                .slice(0, 2)
        ).toEqual([120.5, 420.5])
    })

    it('add Trick: a third of the Trick members points, while a Perfect Lock runs', () => {
        const plock = skillCard(NOTE, 1, PLOCK, 0, { duration: 5 })
        const trick = { ...member(PLAIN), sisNames: ['Trick'] }
        const l = live({ 0: member(plock), 1: trick, 2: trick }, fakeChart('trick', taps(1)))
        // two Trick members: 2 × ceil(11000 × 33 / 100); a real Perfect under Perfect Lock scores 1.35
        expect(l.play().score).toBe(tapAt(99000 + 2 * 3630, true))
    })

    it('add no Trick for a card of another attribute', () => {
        // A Trick can be worn only by a card of its attribute (school_idol_skill/trigger.lua
        // matchToAttribute) and raises only that attribute (live_effect.lua calculateEnhanceEffect): a
        // Smile card's Trick adds nothing on a Pure song. Her Pure points are 10,000 (bond goes to Smile).
        const plock = skillCard(NOTE, 1, PLOCK, 0, { duration: 5 })
        const smileCard = fakeCard(900060, { attribute: 0 })
        const trick = { ...member(smileCard), sisNames: ['Trick'] }
        const l = live({ 0: member(plock), 1: trick }, fakeChart('trick-attribute', taps(1)))
        expect(l.play().score).toBe(tapAt(8 * 11000 + 10000, true))
    })

    it('add Perfect Score Up to Perfects and Combo Fever at the combo rate', () => {
        const psu = skillCard(NOTE, 1, PSU, 2000, { duration: 5 })
        const fever = skillCard(NOTE, 1, CF, 100, { duration: 5 })
        const chart = fakeChart('bonuses', taps(1))
        const base = live({}, chart).play().score
        expect(live({ 0: member(psu), 1: member(fever) }, chart).play().score - base).toBe(2100)
    })
})

describe('Param Up', () => {
    it("plays its value as the game's multiplier", () => {
        // The game keeps Param Up as a multiplier and multiplies the status by it (character.lua
        // recalculate_buff_status); the site's +215% is the game's 3.15, exactly.
        const param = skillCard(NOTE, 1, PARAM, 215, { duration: 5 })
        const skills = memberSkills(teamWith(PLAIN, { 0: member(param) }))
        expect(skills[0]?.card.values[0]).toBe(3.15)
    })
})

describe('skill targets', () => {
    const team = [NOZOMI, NICO, ...Array(7).fill(PLAIN)]

    it('reach the members of any unit type they name, by her base type', () => {
        // skill_target.lua isSatisfiedUnitType: any kind-3 row may match (unit.unit_type.id)
        expect(
            targetMembers(
                PARAM,
                [
                    [3, 7],
                    [3, 9],
                ],
                0,
                team
            )
        ).toEqual([0, 1])
    })

    it('are only member tags for a Param Sync', () => {
        // character.lua canSync looks at the member-tag rows only; any teammate but herself
        expect(targetMembers(SYNC, [[3, 7]], 0, team)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    })
})

describe('a repeated Param Sync', () => {
    it('picks among the teammates the Sync names, for the repeater, never herself', () => {
        // The Sync names Nico; the repeater is a Nico herself, so she must not pick herself
        // (character.lua canSync excludes the member running the effect; sim.py sync_targets(index)).
        const sync = skillCard(NOTE, 1, SYNC, 1, { duration: 10 })
        game.cards[sync] = { targets: [[10, 8]] } // BiBi: the Nicos, in this team
        const nicoRepeat = skillCard(NOTE, 2, 2100, 0, { changes: { character: 9 } })
        const l = live(
            { 0: member(nicoRepeat), 2: member(NICO), 8: member(sync) },
            fakeChart('sync-repeat', taps(2)),
            {},
            { random: scripted(0, 0, 0, 0, 0) }
        )
        l.play()
        // (the Sync card fires again when its effect ends; only the first two matter here)
        const syncs = l.trace
            .filter((t) => t.event === 'sync')
            .map((t) => [t.member, t.value])
            .slice(0, 2)
        // the Sync card picks the first Nico (the repeater, member 0); the repeater's copy can only
        // pick the other Nico, member 2
        expect(syncs).toEqual([
            [8, 0],
            [0, 2],
        ])
    })
})
