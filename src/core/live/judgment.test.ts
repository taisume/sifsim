import { describe, expect, it } from 'vitest'
import { Difficulty } from '../../database/Chart'
import { holdOverall, judge } from './judgment'

const PERFECT = 0
const GREAT = 1
const GOOD = 2
const BAD = 3
const MISS = 4

describe('judge', () => {
    it('keeps a judgment when no Perfect Lock runs', () => {
        expect(judge(GREAT, false, 'none')).toEqual({ judgment: GREAT, totallyPerfect: false })
    })

    it('marks a real Perfect under Perfect Lock as totally perfect', () => {
        expect(judge(PERFECT, false, 'weak')).toEqual({ judgment: PERFECT, totallyPerfect: true })
    })

    it('turns a Great into a Perfect under Perfect Lock without the bonus', () => {
        expect(judge(GREAT, false, 'strong')).toEqual({ judgment: PERFECT, totallyPerfect: false })
    })

    it('has the weak Perfect Lock turn only Greats into Perfects', () => {
        expect(judge(GREAT, false, 'weak').judgment).toBe(PERFECT)
        expect(judge(GOOD, false, 'weak').judgment).toBe(GOOD)
    })

    it('has the strong Perfect Lock turn Greats and Goods into Perfects, not Bads', () => {
        expect(judge(GOOD, false, 'strong').judgment).toBe(PERFECT)
        expect(judge(BAD, false, 'strong').judgment).toBe(BAD)
        expect(judge(MISS, false, 'strong').judgment).toBe(MISS)
    })

    it('raises every hit on Easy, and Greats and Goods on Normal, to Perfect first', () => {
        // note.lua difficulty_adjusters, applied to every tap and release before swing notes and locks
        expect(judge(BAD, false, 'none', Difficulty.Easy).judgment).toBe(PERFECT)
        expect(judge(MISS, false, 'none', Difficulty.Easy).judgment).toBe(MISS)
        expect(judge(GOOD, false, 'none', Difficulty.Normal).judgment).toBe(PERFECT)
        expect(judge(BAD, false, 'none', Difficulty.Normal).judgment).toBe(BAD)
        expect(judge(GREAT, false, 'none', Difficulty.Hard).judgment).toBe(GREAT)
        // a raised Perfect is a real Perfect: under a lock it scores the higher rate
        expect(judge(GREAT, false, 'weak', Difficulty.Normal)).toEqual({
            judgment: PERFECT,
            totallyPerfect: true,
        })
    })

    it('raises a swing note one step before Perfect Lock', () => {
        expect(judge(GOOD, true, 'none').judgment).toBe(GREAT)
        expect(judge(BAD, true, 'none').judgment).toBe(GOOD)
        expect(judge(MISS, true, 'none').judgment).toBe(MISS)
        // Good -> Great (swing) -> Perfect (weak lock); it was not a Perfect before the lock: no bonus.
        expect(judge(GOOD, true, 'weak')).toEqual({ judgment: PERFECT, totallyPerfect: false })
        // Great -> Perfect (swing), then under a lock it counts as a real Perfect.
        expect(judge(GREAT, true, 'weak')).toEqual({ judgment: PERFECT, totallyPerfect: true })
    })
})

describe('holdOverall', () => {
    it("is the worse of a hold's press and release", () => {
        expect(holdOverall(PERFECT, GOOD)).toBe(GOOD)
        expect(holdOverall(GREAT, PERFECT)).toBe(GREAT)
    })
})
