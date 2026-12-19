import { describe, expect, it } from 'vitest'
import { accessories, cards, charts } from '../database'
import { loadSiteDatabase } from './database'

describe('loadSiteDatabase', () => {
    it("loads the site's own data files", () => {
        loadSiteDatabase()

        expect(cards.get(3186)?.skill.effect.type).toBe(2400)
        expect(accessories.get('487')).toBeDefined()
        expect(charts.get('Live_s0775.json')?.notes.length).toBe(993)
    })
})
