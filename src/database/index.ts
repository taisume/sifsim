import { reactive, ref } from 'vue'
import { Accessory } from './Accessory'
import { Card } from './Card'
import { Character, CharacterId } from './Character'
import { Chart, Difficulty } from './Chart'
import { GameData } from './Game'
import { Sis } from './Sis'

export const isLoading = ref(true)

export const accessories = new Map<string, Accessory>()
export const cards = new Map<number, Card>()
export const characters = new Map<CharacterId, Character>()
export const charts = new Map<string, Chart>()
// SI skills. Percentages are kept as the game's percent values (unit_removable_skill_m.effect_value),
// so they round as the game does (school_idol_skill.lua multiply: math.ceil(base * rate / 100)).
export const sises = new Map<string, Sis>([
    ['Charm', { type: 'score', value: 2.5 }],
    ['Heal', { type: 'heal', value: 480 }],
    ['Trick', { type: 'plock', value: 33 }],
    ['Grand', { type: 'self', value: 53 }],
    ['Char', { type: 'self', value: 29 }],
    ['Midi', { type: 'self', value: 21 }],
    ['Petit', { type: 'self', value: 13 }],
    ['Trill', { type: 'self', value: 28 }],
    ['Cross', { type: 'self', value: 16 }],
    ['Ring', { type: 'self', value: 10 }],
    ['Bloom', { type: 'team', value: 4 }],
    ['Veil', { type: 'team', value: 2.4 }],
    ['Aura', { type: 'team', value: 1.8 }],
    ['Nonet', { type: 'team', value: 4.2 }],
    ['Nonet Petit', { type: 'team', value: 1.5 }],
    ['Wink', { type: 'flat', value: 1400 }],
    ['Perfume', { type: 'flat', value: 450 }],
    ['Kiss', { type: 'flat', value: 200 }],
])

// The game's own facts that the site's data lacks (game.json); filled in place by loadDatabase.
export const game: GameData = { girls: {}, cards: {}, accessories: {}, extraAccessories: {} }

export type DatabaseFiles = {
    cards?: Record<string, Card>
    accessories?: Record<string, Accessory>
    characters?: Record<string, Character>
    charts?: Record<string, Chart>
    game?: GameData
}

export async function initDatabase(difficulty: Difficulty) {
    isLoading.value = true

    await Promise.all([
        initCharts(difficulty),
        initFile('accessories', 'accessories'),
        initFile('cards', 'cards'),
        initFile('characters', 'characters'),
        initFile('game', 'game'),
    ])

    isLoading.value = false
}

// Fills the maps from the data files' contents: the browser fetches them, tests read them from disk.
// Charts replace the ones loaded before (the site holds one difficulty at a time).
export function loadDatabase(data: DatabaseFiles) {
    if (data.accessories) {
        Object.entries(data.accessories).forEach(([id, accessory]) =>
            accessories.set(id, reactive(accessory))
        )
    }

    if (data.cards) {
        Object.entries(data.cards).forEach(([id, card]) => cards.set(+id, reactive(card)))
    }

    if (data.characters) {
        Object.entries(data.characters).forEach(([id, character]) => characters.set(+id, character))
    }

    if (data.charts) {
        charts.clear()
        Object.entries(data.charts).forEach(([id, chart]) => charts.set(id, chart))
    }

    if (data.game) {
        Object.assign(game, data.game)
        Object.entries(data.game.extraAccessories).forEach(([id, accessory]) =>
            accessories.set(id, reactive(accessory))
        )
    }
}

const loadedFiles = new Set<string>()

async function initFile(name: string, key: Exclude<keyof DatabaseFiles, 'charts'>) {
    if (loadedFiles.has(name)) return

    loadDatabase({ [key]: await loadJson(name) })
    loadedFiles.add(name)
}

let currentDifficulty: Difficulty | undefined

async function initCharts(difficulty: Difficulty) {
    if (currentDifficulty === difficulty) return

    currentDifficulty = difficulty

    loadDatabase({ charts: await loadJson(`charts/${difficulty}`) })
}

async function loadJson(name: string) {
    return await (await fetch(`/database/${name}.json`)).json()
}
