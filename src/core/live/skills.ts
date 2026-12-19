/* eslint-disable @typescript-eslint/no-non-null-assertion */

import { EffectType, TriggerType } from '../../database/Skill'
import type { Live, Pending } from './Live'
import { Effect, Group, MemberSkill, targetMembers } from './skill-data'

type Dispatch = { member: number; effect: Effect }

// A skill as the repeaters remember it: the effect, with the boost it started with
// (skill.lua pushSyncStatus: the stacked skill keeps its boosted values and SI skills).
type Remembered = { effect: Effect; boost: number }

// Plain numbers for the hot loop (an imported enum is read through a getter under vite-node).
const TIME: number = TriggerType.Time
const NOTE: number = TriggerType.Note
const COMBO: number = TriggerType.Combo
const PERFECT: number = TriggerType.Perfect
const STAR_PERFECT: number = TriggerType.StarPerfect
const CHAIN: number = TriggerType.Chain
const AMP: number = EffectType.Amp
const ENCORE: number = EffectType.Encore
const SYNC: number = EffectType.Sync
const SPARK: number = EffectType.Spark

// The members' skills in one live: triggers, rolls, the order skills start in, and their effects
// (m_live/model/skill_controller.lua, m_live/skill.lua, m_live/model/trigger/*.lua).
export class Skills {
    private readonly skills: (MemberSkill | undefined)[]
    private readonly order: Record<Group, number[]>
    private readonly chainCards: number[]
    private readonly cardIds: number[]
    // who is checked at a frame step, and after a judged note, in the order they roll
    private readonly stepOrder: { member: number; group: Group }[]
    private readonly noteStepOrder: { member: number; group: Group }[]
    private boostFirst = false

    // a member's own effect is running: her trigger is not checked (skill.lua dispatch)
    private readonly active: boolean[] = Array(9).fill(false)
    private readonly timedEnd: boolean[] = Array(9).fill(false)
    // count triggers (trigger/base.lua isReady)
    private readonly previous: number[] = Array(9).fill(0)
    private readonly current: number[] = Array(9).fill(0)
    private readonly fired: number[] = Array(9).fill(0)
    // time triggers: the pending step a member's clock is due at
    private readonly timers: (number | undefined)[] = Array(9).fill(undefined)
    // Chain cards: the girls seen using a skill since the card last fired (trigger/other_member.lua)
    private readonly seen: Set<number>[] = [...Array(9)].map(() => new Set<number>())
    private chainDue = false

    // Skill Level Boosts waiting, oldest first, with the frame they were made in
    // (model/skill_boost_queue.lua).
    private readonly boosts: { levels: number; stamp: number }[] = []
    // What repeaters copy (model/skill_stack.lua).
    private stack: Remembered[] = []
    private pushedStamp = 0
    private poppedStamp = 0
    // A repeater running a timed effect she copied: her rolls are wasted until it ends
    // (character.lua activateSkillEffect returns while skill.is_active).
    private readonly copying: boolean[] = Array(9).fill(false)
    // Charge Spark accessories: their counters of the skills they watch, newest last, and the count kept
    // for the bonus (model/skill_count_trigger.lua; controller/spark.lua keepSkillCount). A repeater
    // wearing one gets a new counter with each copy (see repeat).
    private readonly sparkCounters: { count: number; ready: boolean }[][] = [...Array(9)].map(
        () => [{ count: 0, ready: false }]
    )
    private readonly sparkKept: number[] = Array(9).fill(0)
    // Each accessory's own duration (seconds), which only a boost changes (see run).
    private readonly accessoryDuration: number[] = Array(9).fill(0)

    // Reused by every skill step (no allocation in the hot loop).
    private readonly lists: Record<Group, Dispatch[]> = {
        boost: [],
        active: [],
        repeat: [],
        passive: [],
    }
    private readonly timerDue: boolean[] = Array(9).fill(false)
    private readonly rolledTimers: number[] = []

    public constructor(private readonly live: Live) {
        this.skills = live.ctx.skills
        this.skills.forEach((skill, i) => {
            if (skill?.accessory) this.accessoryDuration[i] = skill.accessory.durations[0]
        })
        this.cardIds = live.ctx.cardIds
        this.order = live.ctx.skillOrder
        this.chainCards = this.order.passive
        this.stepOrder = live.ctx.dispatchOrder
        this.noteStepOrder = live.ctx.noteDispatchOrder
    }

    // The live starts: one coin flip decides whether amps start before or after the other skills
    // (skill_controller.lua random_value), and time triggers start counting.
    public begin() {
        this.boostFirst = this.live.ctx.random() < 0.5
        const clock = this.live.ctx.clock
        this.skills.forEach((skill, i) => {
            if (skill?.trigger === TIME) {
                this.scheduleTimer(i, clock.stepsLater(clock.frames ? 1.5 : 0, skill.every))
            }
        })
    }

    // The skill step after a note is judged, or a frame's (with what is due at it).
    public go(key: number, due: Pending[], isNoteStep = false) {
        let isChainStep = false
        for (const item of due) {
            if (item.kind === 'end') this.end(item.member, key)
            if (item.kind === 'copyEnd') this.endCopy(item.member, key)
            if (item.kind === 'timer' && this.timers[item.member] === item.id) {
                this.timers[item.member] = undefined
                this.timerDue[item.member] = true
            }
            if (item.kind === 'chain') isChainStep = true
        }
        if (isChainStep) this.chainDue = false

        const lists = this.lists
        lists.boost.length = 0
        lists.active.length = 0
        lists.repeat.length = 0
        lists.passive.length = 0
        const rolledTimers = this.rolledTimers
        rolledTimers.length = 0
        // After a judged note only triggers a note can move are checked: combo, Perfects, star
        // Perfects, score and Chain. Note counts change only when a note appears, time triggers only at
        // frame steps, and ends happen only at frame steps, so checking those members after a note
        // would find nothing new (the result is the same as checking everyone, as the game does).
        const order = isNoteStep ? this.noteStepOrder : this.stepOrder
        for (let k = 0; k < order.length; k++) {
            const { member: i, group } = order[k]
            const skill = this.skills[i]
            if (!skill || this.active[i]) continue
            if (!this.isReady(skill, isChainStep)) continue

            if (skill.trigger === TIME) rolledTimers.push(i)
            const effect = this.roll(skill)
            if (effect) {
                this.fired[i]++
                lists[group].push({ member: i, effect })
            }
        }
        for (const item of due) if (item.kind === 'timer') this.timerDue[item.member] = false

        const first = this.boostFirst ? lists.boost : lists.active
        const second = this.boostFirst ? lists.active : lists.boost
        for (const dispatch of first) this.start(dispatch, key, false)
        for (const dispatch of second) this.start(dispatch, key, false)
        for (const dispatch of lists.repeat) this.start(dispatch, key, false)
        const passive = lists.passive
        if (passive.length) {
            // One of them, picked at random, goes first; they may use a boost made in this frame
            // (skill_controller.lua activatePassiveSkill: boost_queue.ignoreTimestamp).
            const [chosen] = passive.splice(Math.floor(this.live.ctx.random() * passive.length), 1)
            this.start(chosen, key, true)
            for (const dispatch of passive) this.start(dispatch, key, true)
        }

        // A time trigger's clock starts again once it has rolled; it waits while her own timed effect
        // runs (trigger/time.lua onReady; skill.lua dispatch is skipped while she is active).
        const clock = this.live.ctx.clock
        for (const i of rolledTimers) {
            if (!this.timedEnd[i]) {
                this.scheduleTimer(
                    i,
                    clock.stepsLater(clock.frames ? key + 1 : key, this.skills[i]!.every)
                )
            }
        }
    }

    private isReady(skill: MemberSkill, isChainStep: boolean) {
        const i = skill.member
        if (this.fired[i] >= skill.limit) return false // trigger/base.lua isOverTriggerLimit

        switch (skill.trigger) {
            case TIME:
                return this.timerDue[i]
            case CHAIN: {
                // With exact times a ready Chain card is rolled one frame later (like the Python
                // simulator); in frames, at the next skill step.
                if (!this.live.ctx.clock.frames && !isChainStep) return false
                const ready = this.isChainComplete(i)
                if (ready) this.seen[i].clear()
                return ready
            }
        }

        const live = this.live
        const target =
            skill.trigger === NOTE
                ? live.appearedNotes
                : skill.trigger === COMBO
                ? live.combo
                : skill.trigger === PERFECT
                ? live.perfects
                : skill.trigger === STAR_PERFECT
                ? live.starPerfects
                : live.triggerScore
        const difference = target - this.previous[i]
        this.current[i] = difference < 0 ? 0 : this.current[i] + difference
        this.previous[i] = target

        const required = Math.max(1, Math.floor(skill.every))
        if (this.current[i] < required) return false
        this.current[i] %= required
        return true
    }

    private isChainComplete(i: number) {
        const girls = this.skills[i]!.chain || []
        return girls.length > 0 && girls.every((girl) => this.seen[i].has(girl))
    }

    // The card's own roll; if it fails, the accessory's (skill.lua dispatch, dispatchAccessory).
    private roll(skill: MemberSkill): Effect | undefined {
        if (this.succeeds(skill.card.chance, true)) return skill.card
        const accessory = skill.accessory
        if (!accessory) return undefined
        const counters = this.sparkCounters[skill.member]
        const newest = counters[counters.length - 1]
        if (skill.spark && !newest.ready) return undefined
        if (!this.succeeds(accessory.chance, false)) return undefined
        if (skill.spark) {
            // dispatched: its newest counter starts again (skill.lua dispatch: accessorySkill.trigger.reset())
            newest.ready = false
            newest.count = 0
        }
        return accessory
    }

    // A whole number from 0 to 99 against the rate: chance (less Skill Rate Down, for the card's own
    // skill) × Skill Rate Up, raised (never lowered) by the live's bonus, at most 100
    // (controller/skill_trigger.lua judge, isReady; trigger/base.lua estimateActivationRate).
    private succeeds(chance: number, isCard: boolean) {
        const input = this.live.ctx.input
        if (input.skillChanceBonus === -1) return false // the site's "no skills" what-if

        const base = isCard ? Math.max(0, chance - input.skillChanceReduction * 100) : chance
        const raised = base * this.live.skillRateMultiplier
        const rate = Math.min(100, Math.max(raised, raised * (1 + input.skillChanceBonus)))
        return Math.floor(this.live.ctx.random() * 100) < rate
    }

    private start({ member, effect }: Dispatch, key: number, isPassive: boolean) {
        const live = this.live
        const stamp = this.stamp(key)
        if (this.copying[member]) {
            live.record(key, member, 'blocked', effect.type)
            return
        }
        if (effect.type === ENCORE) {
            this.repeat(member, effect, key, stamp, isPassive)
            return
        }

        const canStart =
            effect.type === AMP ? this.canPushBoost(stamp) : live.canStart(effect, member, key)
        if (!canStart) {
            live.record(key, member, 'blocked', effect.type)
            return
        }

        // skill.lua activate: Chain cards count her, she uses the oldest waiting boost, the repeaters
        // remember her, then her effect starts.
        this.markChain(member, key)
        const boost = this.popBoost(stamp, isPassive)
        this.remember({ effect, boost }, stamp)
        const duration = this.run(effect, boost, member, key, stamp)
        live.record(key, member, 'start', effect.type, this.startValue(effect, boost, member))
        this.countSkill(member)
        this.setActive(member, key, duration)
    }

    // A repeater copies what the repeaters remember (skill_effect/mimic.lua): her own skill starts
    // (and uses up a waiting boost, wasted); the copy keeps the original's boost.
    private repeat(member: number, effect: Effect, key: number, stamp: number, isPassive: boolean) {
        const live = this.live
        const copied = this.recall(stamp)
        if (!copied || (copied.effect.type === AMP && !this.canPushBoost(stamp))) {
            live.record(key, member, 'blocked', effect.type)
            return
        }

        this.markChain(member, key)
        this.popBoost(stamp, isPassive)
        live.record(key, member, 'start', effect.type)
        // The copy is made by Skill.create, which gives her accessory a new counter (skill.lua:
        // accessorySkill.trigger = AccessoryTrigger.getInstance); the old ones keep counting and keeping
        // their counts, but only the newest readies the accessory. Her own start is counted after.
        if (this.skills[member]?.spark) this.sparkCounters[member].push({ count: 0, ready: false })
        this.countSkill(member)
        this.setActive(member, key, 0)

        // A copied Param Sync picks among the teammates it names for the repeater, never herself
        // (sync_status.lua is created for her: findSyncTargetList, character.lua canSync).
        const copiedEffect =
            copied.effect.type === SYNC
                ? {
                      ...copied.effect,
                      targets: targetMembers(SYNC, copied.effect.targetTags, member, this.cardIds),
                  }
                : copied.effect
        const canCopy =
            copiedEffect.type === AMP || live.canStart(copiedEffect, member, key, copied.boost)
        if (!canCopy) {
            live.record(key, member, 'blocked', copiedEffect.type)
            return
        }
        // A copied Charge Spark looks its count up under the repeater's own position, where none is kept:
        // it adds nothing (skill_effect/spark.lua; an accessory keeps its count under
        // character.position + 10000, skill.lua).
        const duration = this.run(copiedEffect, copied.boost, member, key, stamp, true)
        const copiedValue = copied.effect.type === SPARK ? 0 : copied.effect.values[copied.boost]
        live.record(key, member, 'copy', copied.effect.type, copiedValue)
        if (duration > 0) {
            this.copying[member] = true
            live.schedule(live.ctx.clock.effectEnd(key, duration), 'copyEnd', member)
        }
    }

    // Starts an effect at a boost; returns how long it lasts.
    private run(
        effect: Effect,
        boost: number,
        member: number,
        key: number,
        stamp: number,
        isCopy = false
    ) {
        if (effect.type === AMP) {
            // skill_effect/gain_skill_level.lua: a boost of its (boosted) value waits for the next skill
            this.boosts.push({ levels: effect.values[boost], stamp })
            return 0
        }
        let duration = effect.durations[boost]
        if (!isCopy && effect === this.skills[member]?.accessory) {
            // An accessory's start resets the card's duration, not the accessory's own, which only a
            // boost writes: once boosted, it lasts the boosted time even when unboosted (skill.lua
            // activate, applyBoost, updateRemainingTime). A copy uses the time it was remembered with.
            if (boost > 0) this.accessoryDuration[member] = duration
            duration = this.accessoryDuration[member]
        }
        return this.live.startEffect(
            effect,
            member,
            key,
            boost,
            isCopy ? 0 : this.sparkKept[member],
            duration
        )
    }

    private startValue(effect: Effect, boost: number, member: number) {
        return effect.type === SPARK ? effect.values[boost] * this.sparkKept[member] : boost
    }

    // Instant effects end at the next frame step (skill.lua update); with exact times, at once.
    private setActive(member: number, key: number, duration: number) {
        const clock = this.live.ctx.clock
        if (duration > 0 || clock.frames) {
            this.active[member] = true
            this.timedEnd[member] = duration > 0
            this.live.schedule(clock.effectEnd(key, duration), 'end', member)
            if (duration > 0) this.cancelTimer(member)
        }
    }

    private stamp(key: number) {
        return this.live.ctx.clock.frames ? Math.floor(key) : key
    }

    private canPushBoost(stamp: number) {
        return this.boosts.length === 0 || this.boosts[0].stamp < stamp
    }

    // The oldest waiting boost, unless it was made in this frame (passive skills may use that too).
    private popBoost(stamp: number, ignoreStamp: boolean) {
        const oldest = this.boosts[0]
        if (!oldest || (!ignoreStamp && oldest.stamp === stamp)) return 0
        this.boosts.shift()
        return oldest.levels
    }

    private remember(skill: Remembered, stamp: number) {
        if (this.pushedStamp < stamp) this.stack = []
        this.pushedStamp = stamp
        this.stack.push(skill)
    }

    // The first skill of the latest frame with a start; once copied in a later frame, forgotten
    // (skill_stack.lua pop).
    private recall(stamp: number) {
        if (!this.stack.length) return undefined
        if (this.poppedStamp === stamp) return this.stack[0]
        if (this.poppedStamp > this.pushedStamp) {
            this.stack = []
            return undefined
        }
        this.poppedStamp = stamp
        return this.stack[0]
    }

    // A member's skill started: Charge Spark accessories watching her card's kind of skill count it
    // (skill_controller.lua updateSkillOccurredMap -> onUpdateSkillCountLog; skill_count_trigger.lua).
    private countSkill(member: number) {
        const kind = this.skills[member]?.card.type
        this.skills.forEach((skill, w) => {
            const spark = skill?.spark
            if (!spark || spark.counts !== kind) return
            for (const counter of this.sparkCounters[w]) {
                counter.count++
                if (spark.every && counter.count % spark.every === 0) {
                    counter.ready = true
                    this.sparkKept[w] = counter.count
                }
            }
        })
    }

    private endCopy(member: number, key: number) {
        if (!this.copying[member]) return
        this.copying[member] = false
        this.live.endEffect(member, key)
    }

    private end(member: number, key: number) {
        if (!this.active[member]) return
        this.active[member] = false
        if (this.timedEnd[member]) this.live.endEffect(member, key)

        const skill = this.skills[member]
        if (this.timedEnd[member] && skill?.trigger === TIME) {
            this.scheduleTimer(member, this.live.ctx.clock.stepsLater(key, skill.every))
        }
        this.timedEnd[member] = false
    }

    // Every Chain card naming this member's girl counts her (skill.lua activate:
    // other_member_trigger.update); a Chain card's own skills don't count.
    private markChain(member: number, key: number) {
        const skill = this.skills[member]
        if (!skill || skill.trigger === CHAIN) return
        for (const c of this.chainCards) {
            if (c === member || !this.skills[c]!.chain?.includes(skill.girl)) continue
            this.seen[c].add(skill.girl)
            if (!this.isChainComplete(c)) continue

            const clock = this.live.ctx.clock
            if (clock.frames) {
                this.live.schedule(Math.ceil(key) + 0.5, 'step')
            } else if (!this.chainDue) {
                this.chainDue = true
                this.live.schedule(clock.nextStep(key), 'chain')
            }
        }
    }

    private scheduleTimer(member: number, key: number) {
        this.cancelTimer(member)
        const ctx = this.live.ctx
        // No time trigger fires once the last note has appeared (trigger/time.lua is_paused,
        // notes.lua checkNextNote: noMoreSkills).
        const last = ctx.clock.frames ? Math.floor(ctx.lastAppearKey) + 0.5 : ctx.lastAppearKey
        if (key > last) return
        this.timers[member] = this.live.schedule(key, 'timer', member)
    }

    private cancelTimer(member: number) {
        const id = this.timers[member]
        if (id === undefined) return
        this.live.cancel(id)
        this.timers[member] = undefined
    }
}
