import {
    COMBO_FEVER_CAP,
    comboFeverRate,
    comboRate,
    JUDGMENT_RATE,
    PERFECT,
    PSU_CAP,
    SWING_FACTOR,
    TOTALLY_PERFECT_RATE,
} from './constants'

export type Judged = { judgment: number; totallyPerfect: boolean }

export type NoteScoreInput = Judged & {
    status: number // the team's points now: hearts, Param Up, Sync and Trick already in
    press?: Judged // a hold's press; the note's own judgment is its release
    comboBefore: number
    groupMatch: boolean // the member on the note's lane is of the song's group
    attributeMatch: boolean // and of its attribute
    isSwing: boolean
    psu: number // the running Perfect Score Ups' values, summed
    comboFever: number[] // the running Combo Fevers' values
    spark: number // the running Charge Sparks' bonuses, summed
    bonusRate: number // the live's score bonus (the site's Tap Score Bonus), 1 for none
    tapScoreOff: boolean // the site's "Tap Score Bonus −100%" what-if: skills still score
}

// One note's score (m_live/model/score.lua calculate), multiplied in the game's order.
export function noteScore(n: NoteScoreInput) {
    let score = n.status
    score *= judgmentRate(n)
    score *= comboRate(n.comboBefore + 1)
    if (n.groupMatch) score *= 1.1
    if (n.press) score *= judgmentRate(n.press)
    if (n.isSwing) score *= SWING_FACTOR
    if (n.attributeMatch) score *= 1.1
    score = n.tapScoreOff ? 0 : Math.floor(score / 100)

    if (n.judgment === PERFECT) score += Math.min(n.psu, PSU_CAP)
    if (n.comboFever.length) {
        const rate = comboFeverRate(n.comboBefore)
        const fever = n.comboFever.reduce((sum, value) => sum + value * rate, 0)
        score += Math.min(COMBO_FEVER_CAP, Math.ceil(fever))
    }
    score += n.spark

    return Math.ceil(score * n.bonusRate)
}

function judgmentRate({ judgment, totallyPerfect }: Judged) {
    return judgment === PERFECT && totallyPerfect ? TOTALLY_PERFECT_RATE : JUDGMENT_RATE[judgment]
}
