import { accessories, cards, charts } from '../database'
import { Accessory } from '../database/Accessory'
import { Card } from '../database/Card'
import { Chart } from '../database/Chart'
import { Performance } from '../core/simulation/performance'
import { Member, Team } from '../core/Team'
import { SimulationInput } from '../core/live/Context'

// Made-up cards, accessories and charts for tests, added to the site's data maps. Ids start at 900000.

type ChartNote = Chart['notes'][number]

const NO_SKILL: Card['skill'] = {
    trigger: { type: 0, chances: [0], values: [0] },
    effect: { type: 0, durations: [0], values: [0] },
}

// A Pure μ's UR with 10,000 Pure points (11,000 with bond), 1 stamina, no center skill and no skill.
export function fakeCard(id: number, overrides: Partial<Card> = {}) {
    cards.set(id, {
        character: 5,
        group: 1,
        year: 1,
        subunit: 7,
        rarity: 4,
        stats: [0, 10000, 0],
        hp: 1,
        attribute: 1,
        center: { main: { type: 2, value: 0 }, extra: {} },
        skill: NO_SKILL,
        ...overrides,
    })
    return id
}

export function fakeAccessory(id: string, accessory: Accessory) {
    accessories.set(id, accessory)
    return id
}

export function fakeChart(id: string, notes: Partial<ChartNote>[], attribute = 1, group = 1) {
    charts.set(id, {
        title: id,
        difficulty: 6,
        group,
        attribute,
        notes: notes.map((note) => ({
            startTime: 1,
            endTime: note.startTime ?? 1,
            position: 4,
            isStar: false,
            isSwing: false,
            ...note,
        })),
    })
    return id
}

// Taps one second apart from 1 s, on lane 4.
export function taps(count: number, from = 1): Partial<ChartNote>[] {
    return [...Array(count).keys()].map((i) => ({ startTime: from + i, endTime: from + i }))
}

export function member(id: number, level = 100): Member {
    return { card: { id, level, sl: 1 }, sisNames: [] }
}

export function teamOf(make: (index: number) => Member): Team {
    return [...Array(9).keys()].map(make) as Team
}

export function allPerfect(overwrites: Record<number, number> = {}): Performance {
    return { perfect: 1, great: 0, good: 0, bad: 0, miss: 0, overwrites }
}

export function input(team: Team, chartId: string, changes: Partial<SimulationInput> = {}) {
    return {
        team,
        mode: 'normal',
        memoryGalleryBonus: [0, 0, 0],
        guestCenter: null,
        chartId,
        performance: allPerfect(),
        noteSpeed: 10,
        tapScoreBonus: 0,
        skillChanceBonus: 0,
        skillChanceReduction: 0,
        ...changes,
    } as SimulationInput
}

// A random source that returns the given values in turn, then 0.5.
export function scripted(...values: number[]) {
    let i = 0
    return () => (i < values.length ? values[i++] : 0.5)
}

let nextSkillCard = 901000

// A Pure μ's UR (as fakeCard) whose skill is `effect` on `trigger`, every `every`, at skill level 1.
export function skillCard(
    trigger: number,
    every: number,
    effect: number,
    value: number,
    { chance = 100, duration = 0, changes = {} as Partial<Card> } = {}
) {
    return fakeCard(nextSkillCard++, {
        skill: {
            trigger: { type: trigger, chances: [chance], values: [every] },
            effect: { type: effect, durations: [duration], values: [value] },
        },
        ...changes,
    })
}

// Nine plain cards (`plain`), with the given members at their indexes.
export function teamWith(plain: number, members: Record<number, Member>) {
    return teamOf((i) => members[i] || member(plain))
}
