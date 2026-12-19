/* eslint-disable @typescript-eslint/no-non-null-assertion */

import { beforeAll, describe, expect, it } from 'vitest'
import { cards } from '../../database'
import { Group, Rarity } from '../../database/Card'
import { CenterEffectType } from '../../database/Center'
import { loadSiteDatabase, readTeam } from '../../test/database'
import { fakeCard } from '../../test/fixtures'
import { Member, Team } from '../Team'
import { calculateMemberStatus, levelBonus, maxBond } from './points'

const PURE_CHART = 'Live_s0775.json' // Garasu no Hanazono, Master, Pure
const PURE = 1

beforeAll(() => loadSiteDatabase())

function member(id: number, level = 100, sisNames: string[] = []): Member {
    return { card: { id, level, sl: 1 }, sisNames }
}

function nineOf(make: (index: number) => Member): Team {
    return [...Array(9).keys()].map(make) as Team
}

describe('member points', () => {
    it('gives each rarity its maximum bond after idolizing', () => {
        expect([1, 2, 3, 4, 5].map((rarity) => maxBond(rarity))).toEqual([50, 200, 500, 1000, 750])
    })

    it('adds the Level Cap Jewel bonus by level', () => {
        expect([100, 101, 500].map(levelBonus)).toEqual([0, 16, 12450])
    })

    it('gives an idolized SR 500 bond, not 1000', () => {
        const [id, sr] = [...cards.entries()].find(
            ([, card]) => card.rarity === Rarity.SR && card.attribute === PURE
        )!
        const status = calculateMemberStatus(
            nineOf(() => member(id)),
            [0, 0, 0],
            null,
            PURE_CHART
        )
        expect(status[0].final[PURE]).toBe(sr.stats[PURE] + 500)
    })

    it('gives a UR at level 500 its jewel bonus and 1000 bond', () => {
        const status = calculateMemberStatus(
            nineOf(() => member(3186, 500)),
            [0, 0, 0],
            null,
            PURE_CHART
        )
        expect(status[0].final[PURE]).toBe(5260 + 12450 + 1000)
    })

    it("rounds each of a member's own SI skills up separately", () => {
        const team = nineOf(() => member(3186, 500, ['Grand', 'Midi']))
        const status = calculateMemberStatus(team, [0, 1000, 0], null, PURE_CHART)
        // 19710 = 18710 + museum 1000; ceil(19710 × 53 / 100) = 10447; ceil(19710 × 21 / 100) = 4140
        expect(status[0].final[PURE]).toBe(19710 + 10447 + 4140)
    })

    it('rounds an SI skill percentage up from points × percent / 100, as the game does', () => {
        // school_idol_skill.lua multiply: math.ceil(base * rate / 100). 18725 × 28 / 100 is 5243 exactly,
        // while 18725 × 0.28 comes out a hair above it.
        const team = nineOf(() => member(3186, 500, ['Trill']))
        const status = calculateMemberStatus(team, [0, 15, 0], null, PURE_CHART)
        expect(status[0].final[PURE]).toBe(18725 + 5243)
    })

    it('rounds a center bonus up from points × (percent × 0.01), as the game does', () => {
        // center_skill.lua: rate = effect_value * 0.01, then math.ceil(source * rate). 11000 × 0.07 comes
        // out a hair above 770, so the game gives 771.
        const plain = fakeCard(900050)
        const guest = { main: { type: CenterEffectType.PureAngel, value: 7 }, extra: {} }
        const status = calculateMemberStatus(
            nineOf(() => member(plain)),
            [0, 0, 0],
            guest,
            PURE_CHART
        )
        expect(status[0].points[PURE]).toBe(11000 + 771)
    })

    it('multiplies only level stats and bond by a team SI skill', () => {
        const team = nineOf((i) => member(3186, 500, i === 0 ? ['Veil'] : []))
        const status = calculateMemberStatus(team, [0, 1000, 0], null, PURE_CHART)
        // ceil(18710 × 0.024) = 450 for every member; the museum's 1000 is not multiplied
        expect(status.map((s) => s.final[PURE])).toEqual(Array(9).fill(18710 + 1000 + 450))
    })

    it('counts Nonet only for nine different girls of one group', () => {
        const sameGirl = calculateMemberStatus(
            nineOf((i) => member(3186, 500, i === 0 ? ['Nonet'] : [])),
            [0, 0, 0],
            null,
            PURE_CHART
        )
        expect(sameGirl[0].final[PURE]).toBe(18710)

        const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(
            (girl) =>
                [...cards.entries()].find(
                    ([, card]) =>
                        card.character === girl &&
                        card.group === Group.Muse &&
                        card.rarity === Rarity.UR
                )![0]
        )
        const team = nineOf((i) => member(ids[i], 100, i === 0 ? ['Nonet'] : []))
        const nonet = calculateMemberStatus(team, [0, 0, 0], null, PURE_CHART)
        const first = cards.get(ids[0])!
        const base = first.stats[PURE] + (first.attribute === PURE ? 1000 : 0)
        expect(nonet[0].final[PURE]).toBe(base + Math.ceil((base * 4.2) / 100))
    })

    it("takes a card's member tags from her own unit type when she has one", () => {
        // Album 3903 (Kanon) has unit_m.sub_unit_type_id 10301, tagged 2nd year and Liella!, in place of
        // her girl's tags (1st year...): common/model/unit_type.lua isMemberOf. A guest extra for 1st
        // years misses her; one for 2nd years reaches her. Her own center bonus is the same in both.
        const team = nineOf(() => member(3903))
        const guest = (tag: number) => ({
            main: { type: CenterEffectType.PureAngel, value: 0 },
            extra: { apply: tag, type: CenterEffectType.PureAngel, value: 10 },
        })
        const firstYears = calculateMemberStatus(team, [0, 0, 0], guest(1), PURE_CHART)
        const secondYears = calculateMemberStatus(team, [0, 0, 0], guest(2), PURE_CHART)
        const final = secondYears[0].final[PURE]
        expect(secondYears[0].points[PURE] - firstYears[0].points[PURE]).toBe(
            Math.ceil(final * (10 * 0.01))
        )
    })

    it("counts Nonet by the group's member tag: a collab card does not carry it", () => {
        // school_idol_skill/trigger.lua countByMemberTag counts the members with the group's tag;
        // collab Honoka (album 2327, unit type 901) carries only a collab tag.
        const ids = [1, 2, 3, 4, 5, 6, 7, 8].map(
            (girl) =>
                [...cards.entries()].find(
                    ([, card]) =>
                        card.character === girl &&
                        card.group === Group.Muse &&
                        card.rarity === Rarity.UR
                )![0]
        )
        const team = nineOf((i) => member(i < 8 ? ids[i] : 2327, 100, i === 0 ? ['Nonet'] : []))
        const status = calculateMemberStatus(team, [0, 0, 0], null, PURE_CHART)
        const first = cards.get(ids[0])!
        expect(status[0].final[PURE]).toBe(
            first.stats[PURE] + (first.attribute === PURE ? 1000 : 0)
        )
    })

    it('rounds the center bonus up per member, main and extra separately', () => {
        // Twinkling Winter Rin's center: +9% Pure, and +3% more for μ's members.
        const status = calculateMemberStatus(
            nineOf(() => member(3186)),
            [0, 0, 0],
            null,
            PURE_CHART
        )
        // final 6260: ceil(6260 × 0.09) = 564, ceil(6260 × 0.03) = 188
        expect(status[0].points[PURE]).toBe(6260 + 564 + 188)
    })

    it("adds a guest center's own rounded bonus", () => {
        const guest = cards.get(3186)!.center
        const status = calculateMemberStatus(
            nineOf(() => member(3186)),
            [0, 0, 0],
            guest,
            PURE_CHART
        )
        expect(status[0].points[PURE]).toBe(6260 + 2 * (564 + 188))
    })

    it("matches the Python simulator's points for the saved Pure team", () => {
        // sif.sim.team_stats(team, museum=(1120, 1098, 1100))[1]["points"] for Research/new_param_pure.json
        // (one Pure Grand and one Pure Midi each), 11 December 2026. It rounds nothing, so the client's
        // rounding up (SI skills, center) may add a few points per member.
        const python = [
            60944.0742, 58387.3356, 62426.85, 52960.0668, 67730.37, 60944.0742, 62603.634, 62426.85,
            55680.3306,
        ]
        const status = calculateMemberStatus(
            readTeam('new_param_pure.json'),
            [1120, 1098, 1100],
            null,
            PURE_CHART
        )
        status.forEach((s, i) => {
            expect(s.points[PURE]).toBeGreaterThanOrEqual(python[i])
            expect(s.points[PURE] - python[i]).toBeLessThan(9)
        })
    })
})
