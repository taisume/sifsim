/* eslint-disable @typescript-eslint/no-non-null-assertion */

import { accessories, cards, charts, game, sises } from '../../database'
import { CenterEffectType, CenterSkill } from '../../database/Center'
import { Team } from '../Team'
import { MAX_BOND } from './constants'
import { tagsOf } from './unit-type'

// Each member's points, worked out the way the game client does for a deck
// (common/model/unit/deck.lua getDeckStatus, common/model/unit/center_skill.lua calculateBonus).
export type MemberStatus = {
    points: number[] // [smile, pure, cool] with the center and guest bonuses: what the live uses
    final: number[] // the same before the center and guest bonuses
    hp: number
}

export function maxBond(rarity: number) {
    return MAX_BOND[rarity] ?? 0
}

// Level Cap Jewels: points every attribute gains per level above 100, in runs of levels. Equal to the
// game's level bonus table for every level from 1 to 500 (checked against the llsif project's
// sim_data.json level_bonus on 11 December 2026).
const JEWEL_STEPS = [
    [100, 0],
    [20, 16],
    [20, 17],
    [20, 18],
    [20, 19],
    [20, 20],
    ...[...Array(30).keys()].map((i) => [10, 21 + i]),
]

export function levelBonus(level: number) {
    let bonus = 0
    let from = 0
    for (const [levels, perLevel] of JEWEL_STEPS) {
        bonus += Math.max(0, Math.min(levels, level - from)) * perLevel
        from += levels
    }
    return bonus
}

// Center skill effect -> [attribute it raises, attribute it takes the percentage of]
// (center_skill.lua: GAIN_SMILE, GAIN_PURE_BY_SMILE and so on).
const CENTER_EFFECTS: Record<number, [number, number]> = {
    [CenterEffectType.SmilePrincess]: [0, 0],
    [CenterEffectType.PureAngel]: [1, 1],
    [CenterEffectType.CoolEmpress]: [2, 2],
    [CenterEffectType.PurePrincess]: [1, 0],
    [CenterEffectType.CoolPrincess]: [2, 0],
    [CenterEffectType.SmileAngel]: [0, 1],
    [CenterEffectType.CoolAngel]: [2, 1],
    [CenterEffectType.SmileEmpress]: [0, 2],
    [CenterEffectType.PureEmpress]: [1, 2],
}

// A member SI skill boosts her alone; a team one (Veil, Aura, Bloom, Nonet) boosts everyone.
// The site's SI skill names are generic; they work on the song's attribute.
export function calculateMemberStatus(
    team: Team,
    museum: number[],
    guestCenter: CenterSkill,
    chartId: string
): MemberStatus[] {
    const attribute = charts.get(chartId)!.attribute
    const teamCards = team.map(({ card }) => cards.get(card.id)!)
    const isNonet = fillsANonetGroup(team)

    // Level stats and bond: what a team SI skill multiplies (deck.lua base_smile and so on).
    const bases = team.map(({ card: { level } }, i) => {
        const card = teamCards[i]
        return card.stats.map(
            (value, j) =>
                value + levelBonus(level) + (j === card.attribute ? maxBond(card.rarity) : 0)
        )
    })

    const finals = team.map((member, i) => {
        const accessory = member.accessory
            ? accessories.get(member.accessory.id)!.stats[member.accessory.level - 1]
            : [0, 0, 0]
        const status = bases[i].map((value, j) => value + accessory[j] + (museum[j] || 0))

        // The member's own SI skills: flat points, plus each percentage of her status rounded up on its
        // own (school_idol_skill.lua createEntity multiply; deck.lua applySchoolIdolSkillBonus).
        let gain = 0
        for (const name of member.sisNames) {
            const sis = sises.get(name)
            if (sis?.type === 'flat') gain += sis.value
            if (sis?.type === 'self') gain += Math.ceil((status[attribute] * sis.value) / 100)
        }
        status[attribute] += gain
        return status
    })

    // Team SI skills, each rounded up on its own for every member (deck.lua getDeckStatus deck_bonus).
    // Nonet ones count only when the team fills a group (see fillsANonetGroup).
    const teamRates = team
        .flatMap((member) => member.sisNames)
        .map((name) => [name, sises.get(name)] as const)
        .filter(([name, sis]) => sis?.type === 'team' && (!name.startsWith('Nonet') || isNonet))
        .map(([, sis]) => sis!.value)
    finals.forEach((status, i) => {
        for (const rate of teamRates)
            status[attribute] += Math.ceil((bases[i][attribute] * rate) / 100)
    })

    const center = teamCards[4].center
    return finals.map((final, i) => {
        const bonus = [0, 0, 0]
        addCenterBonus(bonus, center, team[i].card.id, final)
        addCenterBonus(bonus, guestCenter, team[i].card.id, final)
        return {
            final,
            points: final.map((value, j) => value + bonus[j]),
            hp: teamCards[i].hp,
        }
    })
}

// The center's main effect, and its extra effect for members with its tag, each rounded up from the
// points times the percentage as a rate (center_skill.lua calculateBonus: rate = effect_value * 0.01,
// math.ceil(source * rate); applyBaseEffect, applyExtraEffect).
function addCenterBonus(bonus: number[], center: CenterSkill, cardId: number, final: number[]) {
    if (!center) return

    const gain = (type: CenterEffectType | undefined, percent: number | undefined) => {
        const effect = type && CENTER_EFFECTS[type]
        if (!effect || !percent) return
        const [to, from] = effect
        bonus[to] += Math.ceil(final[from] * (percent * 0.01))
    }

    gain(center.main.type, center.main.value)
    const { apply, type, value } = center.extra
    if (apply && tagsOf(cardId).includes(apply)) gain(type, value)
}

// The groups with Nonet SI skills, by member tag: μ's, Aqours, Nijigasaki, Liella!
// (unit_removable_skill_m.trigger_type of the Nonet skills).
const NONET_GROUPS = [4, 5, 60, 143]

// A Nonet counts when as many members carry its group's tag, and are as many different girls, as the group
// has unit types, at most 9 (school_idol_skill/trigger.lua countByMemberTag: a member matches by her own
// unit type's tags; girls are counted by her base unit type). The site's Nonet is not tied to a group: it
// counts for any group the team fills.
function fillsANonetGroup(team: Team) {
    return NONET_GROUPS.some((tag) => {
        const types = Object.values(game.girls).filter((tags) => tags.includes(tag)).length
        const required = Math.min(types, 9)
        const members = team.filter(({ card }) => tagsOf(card.id).includes(tag))
        const girls = new Set(members.map(({ card }) => cards.get(card.id)!.character))
        return members.length >= required && girls.size >= required
    })
}
