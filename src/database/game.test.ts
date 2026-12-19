import { beforeAll, describe, expect, it } from 'vitest'
import { loadSiteDatabase } from '../test/database'
import { accessories, game } from '.'

beforeAll(() => loadSiteDatabase())

describe('game data', () => {
    it('names who Twinkling Winter Rin can sync to', () => {
        // Album 3186 (unit 3233): Param Sync with a first-year (tag 1) μ's (tag 4) member.
        expect(game.cards[3186].targets).toEqual([
            [10, 1],
            [10, 4],
        ])
    })

    it('has a Chain card wait for every girl her trigger names but herself', () => {
        // Album 1350 is Riko (102), whose Chain names Aqours (tag 5) second years (tag 2): Chika (101) and
        // You (105). Worked out from sim_data.json with sif.sim.chain_members on 11 December 2026.
        expect(game.cards[1350].chain).toEqual([101, 105])
    })

    it('has Charge Spark accessories count repeats on their own', () => {
        // UR Shooting Star Medal: counts Repeat (2100) skills, ready every 5. Its count limit (12) is in
        // the data but the game never applies it to an accessory (skill_count_trigger.lua onReady is only
        // reached through reset), so the engine doesn't either.
        const spark = game.accessories['191'].spark
        expect(spark?.counts).toBe(2100)
        expect(spark?.every[0]).toBe(5)
        expect(spark?.limit[0]).toBe(12)
    })

    it('gives score-triggered cards their activation limit', () => {
        // Album 90 (unit 95) fires at most 10 times.
        expect(game.cards[90].limit?.[0]).toBe(10)
    })

    it('adds the Sync and Charge Spark accessories the site lacked', () => {
        // SR Rose Brooch (43): a generic Param Sync accessory the site's data did not have.
        expect(accessories.get('43')?.skill.effect.type).toBe(2400)
        expect(accessories.get('43')?.character).toBe(0)
        // SR Guren Flight-Enabled Version (219): a Charge Spark accessory, with its own counting.
        expect(accessories.get('219')?.skill.effect.type).toBe(2800)
        expect(game.accessories['219'].spark?.counts).toBe(2100)
    })

    it('leaves out the level-up items', () => {
        expect(accessories.get('1001')).toBeUndefined()
        expect(accessories.get('1002')).toBeUndefined()
        expect(accessories.get('1003')).toBeUndefined()
    })
})
