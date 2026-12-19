/* eslint-disable @typescript-eslint/no-non-null-assertion */

import { accessories, cards, game, sises } from '../../database'
import { Targets } from '../../database/Game'
import { EffectType, TriggerType } from '../../database/Skill'
import { Team } from '../Team'
import { tagsOf, tagType } from './unit-type'

// A skill as it plays: values and durations by Skill Level Boost (0 to 16 levels up).
export type Effect = {
    type: EffectType
    chance: number // percent
    values: number[]
    durations: number[]
    charm: number // 2.5 with a Charm SI skill (score skills), else 1
    heal: number // points per stamina healed at full stamina with a Heal SI skill, else 0
    targets: number[] // Param Up: the members it boosts; Param Sync: the members it may copy
    targetTags: Targets // who it names, to work the members out again for a repeater's copy
}

export type Group = 'boost' | 'active' | 'repeat' | 'passive'

export type MemberSkill = {
    member: number
    girl: number
    group: Group
    trigger: TriggerType
    every: number // the trigger's value
    limit: number // activations at most (score triggers), else Infinity
    card: Effect
    accessory?: Effect
    chain?: number[] // the girls a Chain card waits for
    spark?: { counts: number; every: number; limit: number } // a Charge Spark accessory's counting
}

const PLAYED_TRIGGERS = [
    TriggerType.Time,
    TriggerType.Note,
    TriggerType.Combo,
    TriggerType.Score,
    TriggerType.Perfect,
    TriggerType.StarPerfect,
    TriggerType.Chain,
]

const PLAYED_EFFECTS = [
    EffectType.PlockWeak,
    EffectType.Plock,
    EffectType.Heal,
    EffectType.Score,
    EffectType.SRU,
    EffectType.Encore,
    EffectType.PSUOld,
    EffectType.PSU,
    EffectType.CF,
    EffectType.Sync,
    EffectType.Amp,
    EffectType.Param,
    EffectType.Spark,
]

const BOOST_LEVELS = 16

// Each member's skill, or undefined for one with no skill the game plays.
export function memberSkills(team: Team): (MemberSkill | undefined)[] {
    const teamCards = team.map(({ card }) => cards.get(card.id)!)
    const cardIds = team.map(({ card }) => card.id)

    return team.map((member, i) => {
        const card = teamCards[i]
        const skill = card.skill
        if (!PLAYED_TRIGGERS.includes(skill.trigger.type)) return undefined
        if (!PLAYED_EFFECTS.includes(skill.effect.type)) return undefined

        const facts = game.cards[member.card.id] || {}
        const level = member.card.sl
        const sisNames = member.sisNames
        const charm = sisNames.some((name) => sises.get(name)?.type === 'score') ? 2.5 : 1
        const heal = sisNames.some((name) => sises.get(name)?.type === 'heal') ? 480 : 0

        const effect = (
            type: EffectType,
            chances: number[],
            values: number[],
            durations: number[],
            effectLevel: number,
            targets: Targets | undefined
        ): Effect => ({
            type,
            chance: atLevel(chances, effectLevel),
            values: byBoost(values, effectLevel).map((value) => scale(type, value, charm)),
            durations: byBoost(durations, effectLevel),
            charm,
            heal,
            targets: targetMembers(type, targets, i, cardIds),
            targetTags: targets || [],
        })

        const result: MemberSkill = {
            member: i,
            girl: tagType(member.card.id),
            group:
                skill.effect.type === EffectType.Amp
                    ? 'boost'
                    : skill.trigger.type === TriggerType.Chain
                    ? 'passive'
                    : skill.effect.type === EffectType.Encore
                    ? 'repeat'
                    : 'active',
            trigger: skill.trigger.type,
            every: atLevel(skill.trigger.values, level),
            limit: facts.limit ? atLevel(facts.limit, level) : Infinity,
            card: effect(
                skill.effect.type,
                skill.trigger.chances,
                skill.effect.values,
                skill.effect.durations,
                level,
                facts.targets
            ),
            chain: facts.chain,
        }

        if (member.accessory) {
            const accessory = accessories.get(member.accessory.id)
            const accessoryLevel = member.accessory.level
            if (accessory && PLAYED_EFFECTS.includes(accessory.skill.effect.type)) {
                const accessoryFacts = game.accessories[member.accessory.id] || {}
                result.accessory = effect(
                    accessory.skill.effect.type,
                    accessory.skill.trigger.chances,
                    accessory.skill.effect.values,
                    accessory.skill.effect.durations,
                    accessoryLevel,
                    accessoryFacts.targets
                )
                if (accessoryFacts.spark) {
                    result.spark = {
                        counts: accessoryFacts.spark.counts,
                        every: atLevel(accessoryFacts.spark.every, accessoryLevel),
                        limit: atLevel(accessoryFacts.spark.limit, accessoryLevel),
                    }
                }
            }
        }

        return result
    })
}

function atLevel(values: number[], level: number) {
    return values[Math.min(level, values.length) - 1] ?? 0
}

// The value at the skill's level and at each level up to 16 more (a Skill Level Boost); past the top
// level a skill keeps its top value (m_live/skill.lua applyBoost: UnitSkill.findHighestLevel).
function byBoost(values: number[], level: number) {
    return [...Array(BOOST_LEVELS + 1).keys()].map((boost) => atLevel(values, level + boost))
}

function scale(type: EffectType, value: number, charm: number) {
    switch (type) {
        case EffectType.SRU:
        case EffectType.Param:
            // The game keeps these as multipliers (1.14 for +14%) and multiplies by them
            // (trigger/base.lua estimateActivationRate; character.lua recalculate_buff_status). The site
            // keeps the percentage: back to the decimal multiplier, the very number the game has
            // (1 + 14 / 100 alone comes out a hair above 1.14).
            return Number((1 + value / 100).toFixed(10))
        case EffectType.Score:
            return Math.ceil(value * charm)
        case EffectType.Amp:
            return Math.min(Math.floor(value), BOOST_LEVELS)
        default:
            return value
    }
}

// Param Up: the members its targets name (all, if none): one of the rarities, attributes and unit types
// it names (the card's base type), and every member tag (common/model/unit/skill_target.lua
// isSatisfiedEverything). Param Sync: any teammate but herself with every member tag it names; its other
// rows don't count (m_live/character.lua canSync). `team` is the members' card ids.
export function targetMembers(
    type: EffectType,
    targets: Targets | undefined,
    self: number,
    team: number[]
) {
    if (type !== EffectType.Param && type !== EffectType.Sync) return []
    const rows = targets || []
    return team
        .map((cardId, i) => ({ cardId, i }))
        .filter(({ cardId, i }) =>
            type === EffectType.Sync ? i !== self && hasTags(cardId, rows) : isNamed(cardId, rows)
        )
        .map(({ i }) => i)
}

const RARITY = 1
const ATTRIBUTE = 2
const UNIT_TYPE = 3
const MEMBER_TAG = 10

function hasTags(cardId: number, rows: Targets) {
    const tags = tagsOf(cardId)
    return rows.every(([kind, value]) => kind !== MEMBER_TAG || tags.includes(value))
}

function isNamed(cardId: number, rows: Targets) {
    const card = cards.get(cardId)!
    const oneOf = (kind: number, actual: number) => {
        const named = rows.filter(([k]) => k === kind).map(([, value]) => value)
        return named.length === 0 || named.includes(actual)
    }
    return (
        oneOf(RARITY, card.rarity) &&
        oneOf(ATTRIBUTE, card.attribute + 1) && // the game counts attributes from 1
        oneOf(UNIT_TYPE, card.character) &&
        hasTags(cardId, rows)
    )
}
