import { FRAME_RATE } from './constants'

// When things happen in a live, as sortable keys.
//
// The game runs in frames (m_live/controller/base.lua processNotes). In each frame it first judges the
// notes due (each one followed by a skill step with no time passing: m_live/model/notes.lua addScore),
// then lets at most one more note appear (notes.lua checkNextNote), then runs the frame's skill step:
// effects whose time is up end, triggers are checked, skills start (m_live/model/skill_controller.lua
// start). Keys: frame f's notes are at f, its appearance at f + 0.25, its skill step at f + 0.5.
//
// With exact times (for comparing with the Python simulator, which has no frames) a key is the time.
export type Clock = {
    readonly frames: boolean
    // a note judged at `time`
    note(time: number): number
    // a note due to appear at `time`, after a note that appeared at `previous` (one per frame)
    appear(time: number, previous: number | undefined): number
    // the skill step that follows an appearance
    stepAfter(key: number): number
    // when an effect started at `key` that lasts `duration` seconds ends
    effectEnd(key: number, duration: number): number
    // the next frame's skill step (exact times: one frame later)
    nextStep(key: number): number
    // the skill step after `frames` frames counted from the step at `key` (`frames` >= 1)
    stepsLater(key: number, seconds: number): number
}

const EPSILON = 1e-9

export const exactClock: Clock = {
    frames: false,
    note: (time) => time,
    appear: (time) => time,
    stepAfter: (key) => key,
    effectEnd: (key, duration) => key + duration,
    nextStep: (key) => key + 1 / FRAME_RATE,
    stepsLater: (key, seconds) => key + seconds,
}

const frameOf = (time: number) => Math.ceil(time * FRAME_RATE - EPSILON)

export const frameClock: Clock = {
    frames: true,
    note: frameOf,
    appear: (time, previous) =>
        Math.max(frameOf(time), previous === undefined ? -Infinity : Math.floor(previous) + 1) +
        0.25,
    stepAfter: (key) => Math.floor(key) + 0.5,
    // An effect counts down by each frame's length from the next skill step on: one started while notes
    // were judged in frame f is first counted down in f's own step, one started in f's step in f + 1's
    // step. It ends in the first step where its remaining time is below zero (m_live/skill.lua update).
    effectEnd: (key, duration) =>
        Math.ceil(key) + Math.floor(duration * FRAME_RATE + EPSILON) + 0.5,
    nextStep: (key) => Math.floor(key) + 1.5,
    // A clock counted in the steps from `key` (included) is due once it has counted `seconds`.
    stepsLater: (key, seconds) =>
        Math.floor(key) + Math.max(1, Math.ceil(seconds * FRAME_RATE - EPSILON)) - 1 + 0.5,
}
