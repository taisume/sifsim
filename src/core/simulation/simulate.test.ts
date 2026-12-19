/* eslint-disable @typescript-eslint/no-non-null-assertion */

import { beforeAll, describe, expect, it } from 'vitest'
import { accessories, cards } from '../../database'
import { loadSiteDatabase, readTeam } from '../../test/database'
import { allPerfect, fakeCard, fakeChart, member, taps, teamOf } from '../../test/fixtures'
import { getSkillDescription, getSkillSimpleDescription } from '../skill'
import { Team } from '../Team'
import { simulateScore } from '.'

const PLAIN = 900001

beforeAll(() => {
    loadSiteDatabase()
    fakeCard(PLAIN)
})

function simulate(team: Team, chartId: string, count: number) {
    return simulateScore(team, 'normal', [0, 0, 0], null, chartId, allPerfect(), 10, 0, 0, 0, count)
}

describe('simulateScore', () => {
    it('simulates the saved Pure team (two Param Sync cards) on Garasu no Hanazono', () => {
        const result = simulate(readTeam('new_param_pure.json'), 'Live_s0775.json', 100)
        expect(result.score.mean).toBeGreaterThan(1e8)
        expect(result.score.mean).toBeLessThan(2e8)
    })

    it('can play every card and every accessory on the site', () => {
        const chart = fakeChart('every-card', taps(30))
        // a card whose own roll always fails, so that every accessory gets its rolls
        const fails = fakeCard(900990, {
            skill: {
                trigger: { type: 3, chances: [0], values: [1] },
                effect: { type: 11, durations: [0], values: [1] },
            },
        })
        for (const id of cards.keys()) {
            expect(() =>
                simulate(
                    teamOf((i) => member(i === 0 ? id : PLAIN, 100)),
                    chart,
                    1
                )
            ).not.toThrow()
        }
        for (const id of accessories.keys()) {
            const wearer = { ...member(fails), accessory: { id, level: 8 } }
            expect(() =>
                simulate(
                    teamOf((i) => (i === 0 ? wearer : member(PLAIN))),
                    chart,
                    1
                )
            ).not.toThrow()
        }
    })

    it('describes every skill without "unsupported"', () => {
        for (const card of cards.values()) {
            expect(getSkillDescription(card.skill, 1)).not.toMatch(/unsupported/)
            expect(getSkillSimpleDescription(card.skill)).not.toContain('?')
        }
        for (const accessory of accessories.values()) {
            expect(getSkillDescription(accessory.skill, 1)).not.toMatch(/unsupported/)
        }
    })

    it('logs a single play for the diagnostics panel', () => {
        const result = simulate(readTeam('new_param_pure.json'), 'Live_s0775.json', 1)
        expect(result.diagnostics.length).toBeGreaterThan(0)
    })
})
