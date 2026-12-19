import { CenterSkill } from '../../database/Center'
import { EffectType } from '../../database/Skill'
import { runSimulation, TraceEntry } from '../live'
import { summarize } from '../presentation'
import { Team } from '../Team'
import { Performance } from './performance'

// Plays a team through a song `count` times with the game's own rules (src/core/live; docs/scoring.md).
export function simulateScore(
    team: Team,
    mode: string,
    memoryGalleryBonus: number[],
    guestCenter: CenterSkill,
    chartId: string,
    performance: Performance,
    noteSpeed: number,
    tapScoreBonus: number,
    skillChanceBonus: number,
    skillChanceReduction: number,
    count: number
) {
    const { results, survivalRate, traces } = runSimulation(
        {
            team,
            mode: mode as 'normal' | 'afk',
            memoryGalleryBonus,
            guestCenter,
            chartId,
            performance,
            noteSpeed,
            tapScoreBonus,
            skillChanceBonus,
            skillChanceReduction,
        },
        count,
        { trace: count === 1 }
    )

    return {
        raw: results,
        ...summarize(results),
        survivalRate,
        diagnostics: count === 1 ? describeTrace(traces[0]) : [],
    }
}

const EVENTS: Record<TraceEntry['event'], string> = {
    roll: 'rolls',
    start: 'starts',
    end: 'ends',
    blocked: 'is blocked:',
    copy: 'copies',
    sync: 'syncs to member (index)',
}

// One line per skill event of a single play, for the page's diagnostics panel. Keys are frames
// (60 a second): a skill started while notes are judged in frame f has key f, one in the frame's own
// skill step f + 0.5.
function describeTrace(trace: TraceEntry[]) {
    return trace.map(({ key, member, event, effect, value }) => {
        const time = (Math.floor(key) / 60).toFixed(3)
        const what = effect !== undefined ? EffectType[effect] || effect : ''
        const detail = value !== undefined ? ` (${value})` : ''
        return `${time} s, frame ${key}: member ${member + 1} ${EVENTS[event]} ${what}${detail}`
    })
}
