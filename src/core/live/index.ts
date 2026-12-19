import { Context, SimulationInput, SimulationOptions } from './Context'
import { Live, PlayResult } from './Live'

export type { SimulationInput, SimulationOptions } from './Context'
export type { PlayResult, TraceEntry } from './Live'

// Plays one team through one song `count` times.
export function runSimulation(
    input: SimulationInput,
    count: number,
    options: SimulationOptions = {}
) {
    const ctx = new Context(input, options)
    const results: PlayResult[] = []
    const traces: Live['trace'][] = []

    for (let i = 0; i < count; i++) {
        const live = new Live(ctx)
        results.push(live.play())
        if (options.trace) traces.push(live.trace)
    }

    return {
        results,
        survivalRate:
            results.filter(({ survivedNotes }) => survivedNotes === ctx.notes.length).length /
            count,
        traces,
        notes: ctx.notes.length,
    }
}
