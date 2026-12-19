import { EffectType } from '../../database/Skill'
import { BAD, BAD_DAMAGE, GREAT, HEAL_BONUS_CAP, MISS, MISS_DAMAGE, STAR_DAMAGE } from './constants'
import { Context, LiveNote, NoteEvent } from './Context'
import { holdOverall, judge, Lock } from './judgment'
import { Judged, noteScore } from './note-score'
import { Effect } from './skill-data'
import { Skills } from './skills'

export type PlayResult = {
    score: number
    scorePerNote: number
    overhealHearts: number
    plockCoverage: number
    survivedNotes: number
}

export type TraceEntry = {
    key: number
    member: number
    event: 'roll' | 'start' | 'end' | 'blocked' | 'copy' | 'sync'
    effect?: number
    value?: number
}

// Something timed waiting to happen at a skill step: an effect ending, a time trigger coming due, a
// Chain card's dispatch, or just a skill step (after a note appears).
export type Pending = {
    key: number
    kind: 'step' | 'end' | 'copyEnd' | 'timer' | 'chain' | 'miss'
    member: number
    id: number
    note?: LiveNote // a missed tap, processed when it passes the miss line
}

const NO_DUE: Pending[] = []

// One live, note by note (m_live/model/notes.lua, m_live/model/score.lua, m_live/model/base_hp.lua).
export class Live {
    public readonly trace: TraceEntry[] = []

    public score = 0
    public judgedNotes = 0
    public appearedNotes = 0
    public combo = 0
    public perfects = 0
    public starPerfects = 0
    public covered = 0
    public hearts = 0
    public overheal = 0 // above 0: the overheal bar; below 0: stamina lost
    public survivedNotes = Infinity

    // Perfect Lock (strong, weak) and the bonuses added to notes; skills fill these in.
    public strongLocks = 0
    public weakLocks = 0
    public psu = 0
    public comboFever: number[] = []
    public spark = 0

    // Skill Rate Up, Param Up, Param Sync and Trick (m_live/character.lua).
    private sru = 0 // the running Skill Rate Up's multiplier, 0 for none
    private readonly buff: number[] = Array(9).fill(0) // points a member's Param Up adds
    private readonly buffFrom: number[] = Array(9).fill(0) // her points when it started
    private readonly buffed: number[] = Array(9).fill(0) // her points with it: buffFrom × its multiplier
    private readonly paramTargets: number[][] = [...Array(9)].map(() => [])
    private paramAdd = 0
    private readonly synced: (number | undefined)[] = Array(9).fill(undefined)
    private readonly syncGain: number[] = Array(9).fill(0)
    private syncAdd = 0
    private trick = 0
    private readonly psuList: number[] = []
    private readonly sparkList: number[] = []
    private readonly running: ({ type: EffectType; value: number } | undefined)[] =
        Array(9).fill(undefined)

    // The score as of the end of the last frame: what score triggers read (see triggerScore).
    private frame = -Infinity
    private committedScore = 0
    private scoreStep = -Infinity

    private readonly presses = new Map<number, Judged>()
    private readonly pending: Pending[] = []
    private nextId = 0
    private readonly skills: Skills

    public constructor(public readonly ctx: Context) {
        this.skills = new Skills(this)
    }

    public play(): PlayResult {
        this.skills.begin()
        for (const event of this.ctx.events) {
            this.runPendingUntil(event.key)
            this.enterFrame(event.key)
            this.handle(event)
        }
        this.runPendingUntil(Infinity)

        const ctx = this.ctx
        return {
            score: this.score,
            scorePerNote: this.score / this.judgedNotes,
            overhealHearts:
                this.hearts >= ctx.maxHearts
                    ? this.hearts
                    : this.hearts + Math.max(this.overheal, 0) / ctx.maxHp,
            plockCoverage: this.covered / this.judgedNotes,
            survivedNotes: this.survivedNotes === Infinity ? this.judgedNotes : this.survivedNotes,
        }
    }

    // The game adds a frame's points to the total only after the frame's skill step (controller/base.lua
    // play: score.commit), and score triggers read that total (trigger/score.lua): a note's points count
    // for them from the next frame. With exact times there are no frames: they see the score at once.
    public get triggerScore() {
        return this.ctx.clock.frames ? this.committedScore : this.score
    }

    private enterFrame(key: number) {
        const frame = Math.floor(key)
        if (frame > this.frame) {
            this.frame = frame
            this.committedScore = this.score
        }
    }

    // Points were added: score triggers look at them in the next frame's skill step, which the game
    // runs every frame (the site only when something is due).
    private scored(key: number) {
        if (!this.ctx.hasScoreTrigger || !this.ctx.clock.frames) return
        const next = Math.floor(key) + 1.5
        if (next > this.scoreStep) {
            this.scoreStep = next
            this.schedule(next, 'step')
        }
    }

    public get lock(): Lock {
        return this.strongLocks > 0 ? 'strong' : this.weakLocks > 0 ? 'weak' : 'none'
    }

    public get heartRate() {
        return 1 + Math.min(this.hearts * this.ctx.heartBonus, HEAL_BONUS_CAP)
    }

    // The team's points now: hearts multiply the members' own points; Param Up and Param Sync add what
    // they took when they started, and Trick while a Perfect Lock runs (m_live/character.lua).
    public get status() {
        const trick = this.lock === 'none' ? 0 : this.trick
        return this.ctx.basePoints * this.heartRate + this.paramAdd + this.syncAdd + trick
    }

    public schedule(key: number, kind: Pending['kind'], member = -1) {
        const item = { key, kind, member, id: this.nextId++ }
        this.insertPending(item)
        return item.id
    }

    private insertPending(item: Pending) {
        let i = this.pending.length
        while (i > 0 && this.pending[i - 1].key > item.key) i--
        this.pending.splice(i, 0, item)
    }

    public cancel(id: number) {
        const i = this.pending.findIndex((item) => item.id === id)
        if (i !== -1) this.pending.splice(i, 1)
    }

    // Skill steps due before `key` (and, with exact times, at it: effects end before a note at the same
    // moment is judged, as in the Python simulator).
    private runPendingUntil(key: number) {
        while (this.pending.length && this.pending[0].key <= key) {
            const stepKey = this.pending[0].key
            this.enterFrame(stepKey)
            const due: Pending[] = []
            while (this.pending.length && this.pending[0].key === stepKey) {
                const item = this.pending.shift() as Pending
                if (item.kind === 'miss' && item.note) this.miss(item.note, item.key)
                else due.push(item)
            }
            if (due.length) this.frameStep(stepKey, due)
        }
    }

    private handle(event: NoteEvent) {
        switch (event.kind) {
            case 'appear':
                this.appearedNotes++
                this.schedule(this.ctx.clock.stepAfter(event.key), 'step')
                if (!this.ctx.clock.frames) this.runPendingUntil(event.key)
                break
            case 'press':
                this.press(event.note, event.key)
                break
            case 'hit':
                this.hit(event.key, event.note)
                break
            case 'miss':
                this.miss(event.note, event.key)
                break
        }
    }

    private judgeNote(note: LiveNote) {
        return judge(
            this.ctx.drawJudgment(note.number),
            note.isSwing,
            this.lock,
            this.ctx.difficulty
        )
    }

    // A hold's press is judged (and Perfect Lock applied) when it is pressed; it scores at the release
    // (notes.lua addScore: the first touch returns before scoring). A press is never judged Miss: a
    // head nobody presses misses once it passes the miss line, like a tap (note.lua getTapAccuracy,
    // _updateHold).
    private press(note: LiveNote, key: number) {
        const judged = this.judgeNote(note)
        if (judged.judgment === MISS) {
            this.insertPending({
                key: note.missKey,
                kind: 'miss',
                member: -1,
                id: this.nextId++,
                note,
            })
            return
        }
        this.presses.set(note.number, judged)
        // The press already breaks the combo if worse than a Great, and a Bad costs stamina
        // (notes.lua processHoldNote: combo.processHoldNote, score_controller.updateDamage).
        if (judged.judgment > GREAT) this.breakCombo(key)
        if (judged.judgment === BAD) this.damage(BAD_DAMAGE, true)
    }

    private hit(key: number, note: LiveNote) {
        let press: Judged | undefined
        if (note.isHold) {
            press = this.presses.get(note.number)
            if (!press) return // not pressed: its head misses at the miss line
        }

        const ctx = this.ctx
        const judged = this.judgeNote(note)
        if (judged.judgment === MISS) {
            // Not hit at all: a tap is missed once it passes the miss line, a hold when it is let go;
            // either way no score and no skill step (notes.lua processMissedNote).
            if (note.isHold) {
                this.miss(note, key)
            } else {
                const id = this.nextId++
                this.insertPending({ key: note.missKey, kind: 'miss', member: -1, id, note })
            }
            return
        }
        const isLocked = this.lock !== 'none'

        this.score += noteScore({
            ...judged,
            status: this.status,
            press,
            comboBefore: this.combo,
            groupMatch: ctx.groupMatch[note.lane],
            attributeMatch: ctx.attributeMatch[note.lane],
            isSwing: note.isSwing,
            psu: this.psu,
            comboFever: this.comboFever,
            spark: this.spark,
            bonusRate: ctx.bonusRate,
            tapScoreOff: ctx.tapScoreOff,
        })
        this.scored(key)

        this.judgedNotes++
        if (isLocked) this.covered++

        // The combo and stamina go by the tap's or release's judgment; the Perfect count by the
        // hold's overall judgment (notes.lua addScore, note.lua score, accuracy.lua).
        const judgment = judged.judgment
        const overall = press ? holdOverall(press.judgment, judgment) : judgment
        if (overall === 0) this.perfects++
        if (note.isStar && judgment === 0) this.starPerfects++
        this.combo = judgment <= GREAT ? this.combo + 1 : 0

        if (note.isStar) {
            if (judgment > GREAT) this.damage(STAR_DAMAGE)
        } else if (judgment === BAD) {
            this.damage(BAD_DAMAGE)
        } else if (judgment === MISS) {
            this.damage(MISS_DAMAGE)
        }

        this.noteStep(key)
    }

    // A note nobody hit (notes.lua processMissedNote): no score and no skill step of its own.
    private miss(note: LiveNote, key: number) {
        this.judgedNotes++
        if (this.lock !== 'none') this.covered++
        this.breakCombo(key)
        this.damage(note.isStar ? STAR_DAMAGE : MISS_DAMAGE)
    }

    // A combo broken with no skill step of its own (a Miss, a hold's press worse than Great) is seen at
    // the frame's skill step, which the game runs every frame (controller/base.lua): combo triggers
    // start counting again from 0 there (trigger/base.lua isReady).
    private breakCombo(key: number) {
        this.combo = 0
        this.schedule(this.ctx.clock.stepAfter(key), 'step')
    }

    // Stamina lost. survivedNotes: the notes finished before stamina ran out (a judged note counts
    // itself already; a hold's press comes before its note is finished).
    public damage(value: number, atPress = false) {
        this.overheal = this.overheal > 0 ? -value : this.overheal - value
        if (this.survivedNotes === Infinity && this.ctx.maxHp + this.overheal <= 0) {
            this.survivedNotes = atPress ? this.judgedNotes : this.judgedNotes - 1
        }
    }

    // Healing: at full stamina a Heal SI skill scores per stamina healed; healing past full stamina
    // fills the overheal bar, and each full bar is a heart, up to the +200% cap
    // (m_live/model/skill_effect/heal.lua, m_live/model/base_hp.lua).
    public heal(value: number, scorePerStamina: number) {
        const ctx = this.ctx
        if (this.overheal >= 0) this.score += value * scorePerStamina
        this.overheal += value
        if (this.overheal >= ctx.maxHp && this.hearts < ctx.maxHearts) {
            const gained = Math.floor(this.overheal / ctx.maxHp)
            this.hearts = Math.min(ctx.maxHearts, this.hearts + gained)
            this.overheal = this.hearts >= ctx.maxHearts ? 0 : this.overheal - gained * ctx.maxHp
        }
    }

    // Skill Rate Up multiplies every roll's chance (controller/skill_rate.lua).
    public get skillRateMultiplier() {
        return this.sru || 1
    }

    // Can this effect start now? (each effect's canActivate; a blocked skill uses up nothing)
    public canStart(effect: Effect, member: number, key: number, boost = 0) {
        void member
        void key
        const duration = effect.durations[boost]
        switch (effect.type) {
            case EffectType.Score:
            case EffectType.Heal:
            case EffectType.Amp:
            case EffectType.Encore:
                return true
            case EffectType.SRU:
                return !this.sru && duration > 0
            case EffectType.Param:
                return duration > 0 && effect.targets.some((j) => !this.buff[j])
            case EffectType.Sync:
                return duration > 0 && effect.targets.length > 0
            default:
                return duration > 0
        }
    }

    // Starts an effect; returns how long it lasts (0 for an instant one).
    public startEffect(
        effect: Effect,
        member: number,
        key: number,
        boost = 0,
        sparkCount = 0,
        duration = effect.durations[boost]
    ) {
        const value = effect.values[boost]
        switch (effect.type) {
            case EffectType.Score:
                this.score += value
                this.scored(key)
                return 0
            case EffectType.Heal:
                this.heal(value, effect.heal)
                this.scored(key)
                return 0
            case EffectType.SRU:
                this.sru = value
                break
            case EffectType.Plock:
            case EffectType.PlockWeak:
                // Trick takes the Trick members' points when the first running lock starts.
                if (this.lock === 'none') this.trick = this.trickNow()
                if (effect.type === EffectType.Plock) this.strongLocks++
                else this.weakLocks++
                break
            case EffectType.PSU:
            case EffectType.PSUOld:
                this.psuList.push(value)
                this.psu += value
                break
            case EffectType.CF:
                this.comboFever.push(value)
                break
            case EffectType.Spark: {
                // its bonus is its value times the count it kept when it became ready
                const bonus = value * sparkCount
                this.sparkList.push(bonus)
                this.spark += bonus
                break
            }
            case EffectType.Param: {
                // Each member it names is boosted once, by her points when it starts, hearts included
                // (skill_effect/gain_status.lua; character.lua applyBuff).
                for (const j of effect.targets) {
                    if (this.buff[j]) continue
                    this.buffFrom[j] = this.ctx.points[j] * this.heartRate
                    this.buffed[j] = this.buffFrom[j] * value
                    this.buff[j] = this.buffed[j] - this.buffFrom[j]
                }
                this.paramTargets[member] = effect.targets
                this.paramAdd = this.buff.reduce((a, b) => a + b, 0)
                break
            }
            case EffectType.Sync: {
                // A random teammate among those it names; the member takes her points (with her Param Up
                // or Sync) in place of her own, keeping her own Param Up (skill_effect/sync_status.lua;
                // character.lua syncStatus, getSyncStatus).
                const target = effect.targets[Math.floor(this.ctx.random() * effect.targets.length)]
                const synced = this.statusOf(target)
                this.synced[member] = synced
                this.syncGain[member] = synced - this.ctx.points[member] * this.heartRate
                this.syncAdd += this.syncGain[member]
                this.record(key, member, 'sync', effect.type, target)
                this.running[member] = { type: effect.type, value: target }
                return duration
            }
        }
        this.running[member] = { type: effect.type, value }
        return duration
    }

    // What a Sync copying member j gets: her own Sync, else her Param Up, else her points now.
    private statusOf(j: number) {
        const synced = this.synced[j]
        if (synced !== undefined) return synced
        if (this.buff[j]) return this.buffed[j]
        return this.ctx.points[j] * this.heartRate
    }

    // Trick: each Trick member's points now, hearts included, times her Trick's percentage, rounded up
    // (character.lua onActivateEnhanceAccuracy: calculate_status; live_effect.lua calculate).
    private trickNow() {
        let trick = 0
        for (const { member, percent } of this.ctx.tricks) {
            trick += Math.ceil((this.ctx.points[member] * this.heartRate * percent) / 100)
        }
        return trick
    }

    public endEffect(member: number, key: number) {
        void key
        const running = this.running[member]
        if (!running) return
        this.running[member] = undefined

        switch (running.type) {
            case EffectType.SRU:
                this.sru = 0
                break
            case EffectType.Plock:
            case EffectType.PlockWeak:
                if (running.type === EffectType.Plock) this.strongLocks--
                else this.weakLocks--
                if (this.lock === 'none') this.trick = 0
                break
            case EffectType.PSU:
            case EffectType.PSUOld:
                // the oldest running bonus goes, not necessarily this one (controller/perfect_bonus.lua pop)
                this.psu -= this.psuList.shift() || 0
                break
            case EffectType.Spark:
                this.spark -= this.sparkList.shift() || 0 // controller/spark.lua pop
                break
            case EffectType.CF:
                this.comboFever.splice(this.comboFever.indexOf(running.value), 1)
                break
            case EffectType.Param:
                for (const j of this.paramTargets[member]) this.buff[j] = 0
                this.paramTargets[member] = []
                this.paramAdd = this.buff.reduce((a, b) => a + b, 0)
                break
            case EffectType.Sync:
                this.syncAdd -= this.syncGain[member]
                this.synced[member] = undefined
                this.syncGain[member] = 0
                break
        }
    }

    public record(
        key: number,
        member: number,
        event: TraceEntry['event'],
        effect?: number,
        value?: number
    ) {
        if (this.ctx.options.trace) this.trace.push({ key, member, event, effect, value })
    }

    // The skill step after a note is judged (notes.lua addScore: skill_controller.go(0, ...)).
    private noteStep(key: number) {
        this.skills.go(key, NO_DUE, true)
    }

    // A frame's skill step (exact times: a moment's), with what is due at it.
    private frameStep(key: number, due: Pending[]) {
        this.skills.go(key, due)
    }
}
