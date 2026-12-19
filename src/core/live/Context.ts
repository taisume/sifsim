/* eslint-disable @typescript-eslint/no-non-null-assertion */

import { toRaw } from 'vue'
import { cards, charts, sises } from '../../database'
import { CenterSkill } from '../../database/Center'
import { normalize, Performance } from '../simulation/performance'
import { Team } from '../Team'
import { Clock, exactClock, frameClock } from './clock'
import { HEAL_BONUS_CAP, heartBonus, NOTE_SPEEDS, TIMING_OFFSET } from './constants'
import { calculateMemberStatus, MemberStatus } from './points'
import { TriggerType } from '../../database/Skill'
import { Group, memberSkills, MemberSkill } from './skill-data'

export type SimulationInput = {
    team: Team
    mode: 'normal' | 'afk'
    memoryGalleryBonus: number[]
    guestCenter: CenterSkill
    chartId: string
    performance: Performance
    noteSpeed: number
    tapScoreBonus: number
    skillChanceBonus: number
    skillChanceReduction: number
}

export type SimulationOptions = {
    exactTimes?: boolean // no frames: for comparing with the Python simulator
    random?: () => number
    trace?: boolean
}

export type LiveNote = {
    number: number // 1-based, in the order notes are judged (the Performance overwrites' numbering)
    start: number // when it reaches the tap circle: TIMING_OFFSET before its chart time
    end: number // a hold's release, likewise (a tap: start)
    lane: number // team index, 0 = leftmost
    isStar: boolean
    isSwing: boolean
    isHold: boolean
    appearKey: number
    pressKey: number // a hold's press (a tap's own key)
    hitKey: number // a tap, or a hold's release
    missKey: number // AFK: when it is missed
}

export type NoteEvent = {
    key: number
    time: number
    kind: 'appear' | 'press' | 'hit' | 'miss'
    note: LiveNote
}

const KIND_ORDER = { appear: 0, press: 1, hit: 2, miss: 2 }

// A note nobody touches is a Miss once it has gone 128 of the 400 pixels of its path past the tap
// circle: 0.32 of its time on screen after it reached it (m_live/note.lua _updateNormal, settings.lua).
const MISS_PAST = 128 / 400

// Everything about one team on one song that does not change between lives.
export class Context {
    public readonly clock: Clock
    public readonly random: () => number
    public readonly difficulty: number
    public readonly notes: LiveNote[]
    public readonly events: NoteEvent[]
    public readonly status: MemberStatus[]
    public readonly points: number[] // each member's points in the song's attribute
    public readonly basePoints: number
    // The Trick members whose Trick raises the song's attribute, with its percentage. A Trick is worn
    // only by a card of its own attribute and raises only that attribute (school_idol_skill/trigger.lua
    // matchToAttribute; live_effect.lua calculateEnhanceEffect).
    public readonly tricks: { member: number; percent: number }[]
    public readonly groupMatch: boolean[]
    public readonly attributeMatch: boolean[]
    public readonly maxHp: number
    public readonly heartBonus: number
    public readonly maxHearts: number
    public readonly bonusRate: number
    public readonly tapScoreOff: boolean
    public readonly lastAppearKey: number
    // The members' skills, their card ids, and the order they roll in: the same for every live.
    public readonly skills: (MemberSkill | undefined)[]
    public readonly hasScoreTrigger: boolean
    public readonly cardIds: number[]
    public readonly skillOrder: Record<Group, number[]>
    // members in the order they roll: everyone (frame steps), and those a judged note can make ready
    public readonly dispatchOrder: { member: number; group: Group }[]
    public readonly noteDispatchOrder: { member: number; group: Group }[]

    private readonly distribution: number[]
    private readonly overwrites: Record<number, number>

    public constructor(
        public readonly input: SimulationInput,
        public readonly options: SimulationOptions
    ) {
        if (input.mode !== 'normal' && input.mode !== 'afk') throw `Unsupported mode: ${input.mode}`

        this.clock = options.exactTimes ? exactClock : frameClock
        this.random = options.random || Math.random

        const chart = charts.get(input.chartId)!
        this.difficulty = chart.difficulty
        const team = toRaw(input.team)
        const teamCards = team.map(({ card }) => cards.get(card.id)!)

        this.skills = memberSkills(team)
        this.hasScoreTrigger = this.skills.some((skill) => skill?.trigger === TriggerType.Score)
        this.cardIds = team.map(({ card }) => card.id)
        // Within a kind, the rightmost card goes first.
        const byPosition = [8, 7, 6, 5, 4, 3, 2, 1, 0]
        const ofGroup = (group: Group) => byPosition.filter((i) => this.skills[i]?.group === group)
        this.skillOrder = {
            boost: ofGroup('boost'),
            active: ofGroup('active'),
            repeat: ofGroup('repeat'),
            passive: ofGroup('passive'),
        }
        const groups: Group[] = ['boost', 'active', 'repeat', 'passive']
        this.dispatchOrder = groups.flatMap((group) =>
            this.skillOrder[group].map((member) => ({ member, group }))
        )
        const movedByNotes = [
            TriggerType.Combo,
            TriggerType.Score,
            TriggerType.Perfect,
            TriggerType.StarPerfect,
        ]
        this.noteDispatchOrder = this.dispatchOrder.filter(({ member }) => {
            const trigger = this.skills[member]?.trigger
            return (
                (trigger !== undefined && movedByNotes.includes(trigger)) ||
                (trigger === TriggerType.Chain && !options.exactTimes)
            )
        })

        this.status = calculateMemberStatus(
            team,
            input.memoryGalleryBonus,
            input.guestCenter,
            input.chartId
        )
        this.points = this.status.map(({ points }) => points[chart.attribute])
        this.basePoints = this.points.reduce((a, b) => a + b, 0)
        this.tricks = team.flatMap((member, i) => {
            if (teamCards[i].attribute !== chart.attribute) return []
            const trick = member.sisNames
                .map((name) => sises.get(name))
                .find((sis) => sis?.type === 'plock')
            return trick ? [{ member: i, percent: trick.value }] : []
        })
        this.groupMatch = teamCards.map((card) => card.group === chart.group)
        this.attributeMatch = teamCards.map((card) => card.attribute === chart.attribute)

        this.maxHp = this.status.reduce((sum, { hp }) => sum + hp, 0)
        this.heartBonus = heartBonus(this.maxHp)
        this.maxHearts = Math.ceil(HEAL_BONUS_CAP / this.heartBonus)

        this.tapScoreOff = input.tapScoreBonus === -1
        this.bonusRate = this.tapScoreOff ? 1 : 1 + input.tapScoreBonus

        const onScreen = NOTE_SPEEDS[input.noteSpeed - 1] ?? NOTE_SPEEDS[NOTE_SPEEDS.length - 1]
        const clock = this.clock

        // Judgment order: by the time each note is judged (a hold at its release), then chart order.
        const judged = chart.notes
            .map((note, index) => ({ note, index }))
            .sort((a, b) => a.note.endTime - b.note.endTime || a.index - b.index)
        const numbers: number[] = []
        judged.forEach(({ index }, i) => (numbers[index] = i + 1))

        // Times in the live: a note is judged TIMING_OFFSET before its chart time, after its on-screen time.
        let previousAppear: number | undefined
        this.notes = chart.notes.map((note, index) => {
            const start = note.startTime - TIMING_OFFSET
            const end = note.endTime - TIMING_OFFSET
            const appearKey = clock.appear(start - onScreen, previousAppear)
            previousAppear = appearKey
            const isHold = note.endTime > note.startTime
            return {
                number: numbers[index],
                start,
                end,
                lane: note.position,
                isStar: note.isStar,
                isSwing: note.isSwing,
                isHold,
                appearKey,
                pressKey: clock.note(start),
                hitKey: clock.note(end),
                missKey: clock.note(start + MISS_PAST * onScreen),
            }
        })
        this.lastAppearKey = previousAppear ?? 0

        const events: NoteEvent[] = []
        for (const note of this.notes) {
            events.push({ key: note.appearKey, time: note.appearKey, kind: 'appear', note })
            if (input.mode === 'afk') {
                events.push({
                    key: note.missKey,
                    time: note.start + MISS_PAST * onScreen,
                    kind: 'miss',
                    note,
                })
            } else {
                if (note.isHold) {
                    events.push({ key: note.pressKey, time: note.start, kind: 'press', note })
                }
                events.push({ key: note.hitKey, time: note.end, kind: 'hit', note })
            }
        }
        this.events = events.sort(
            (a, b) =>
                a.key - b.key ||
                a.time - b.time ||
                a.note.number - b.note.number ||
                KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
        )

        const normalized = normalize(input.performance)
        this.distribution = normalized.map((_, i) =>
            normalized.slice(0, i + 1).reduce((a, b) => a + b)
        )
        this.overwrites = toRaw(input.performance.overwrites)
    }

    // The player's timing for a note: its overwrite, or a draw from the Performance setting (no draw
    // when every note is a Perfect).
    public drawJudgment(number: number) {
        const judgment = this.overwrites[number]
        if (judgment !== undefined) return judgment
        if (this.distribution[0] >= 1) return 0

        const value = this.random()
        const index = this.distribution.findIndex((v) => v >= value)
        return index === -1 ? 0 : index
    }
}
