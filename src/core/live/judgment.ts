import { Difficulty } from '../../database/Chart'
import { GOOD, GREAT, MISS, PERFECT } from './constants'

export type Lock = 'none' | 'weak' | 'strong'

const EASY: number = Difficulty.Easy
const NORMAL: number = Difficulty.Normal

// The judgment a note ends up with: Easy and Normal songs raise it first, then swing notes are raised
// one step, then Perfect Lock applies (m_live/note.lua difficulty_adjusters; m_live/model/accuracy.lua
// change, upgrade; m_live/controller/enhance_accuracy.lua apply). totallyPerfect: it was a Perfect
// before Perfect Lock, while one runs, so it scores the higher rate.
export function judge(
    raw: number,
    isSwing: boolean,
    lock: Lock,
    difficulty: number = Difficulty.Master
) {
    const adjusted = forDifficulty(raw, difficulty)
    const value = isSwing ? upgrade(adjusted) : adjusted
    const totallyPerfect = lock !== 'none' && value === PERFECT
    if (lock === 'strong' && (value === GREAT || value === GOOD)) {
        return { judgment: PERFECT, totallyPerfect }
    }
    if (lock === 'weak' && value === GREAT) {
        return { judgment: PERFECT, totallyPerfect }
    }
    return { judgment: value, totallyPerfect }
}

// On Easy every hit is a Perfect; on Normal Greats and Goods are (note.lua adjustAccuracy, in
// getTapAccuracy and getReleaseAccuracy). A Miss stays a Miss.
function forDifficulty(judgment: number, difficulty: number) {
    if (difficulty === EASY) return judgment === MISS ? MISS : PERFECT
    if (difficulty === NORMAL) return judgment === GREAT || judgment === GOOD ? PERFECT : judgment
    return judgment
}

// Great -> Perfect, Good -> Great, Bad -> Good; a Miss stays a Miss.
function upgrade(judgment: number) {
    return judgment === PERFECT || judgment === MISS ? judgment : judgment - 1
}

// A hold's overall judgment is the worse of its press and release (accuracy.lua getReleaseAccuracy).
export function holdOverall(press: number, release: number) {
    return Math.max(press, release)
}
