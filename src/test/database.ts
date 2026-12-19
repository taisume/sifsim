import { readdirSync, readFileSync } from 'fs'
import { resolve } from 'path'
import { Team } from '../core/Team'
import { loadDatabase } from '../database'

// The site's data files, read from disk so the simulator can run in Node (tests, the cross-check).
const root = resolve(process.cwd(), 'public/database')

let isLoaded = false

export function readDatabaseFile<T>(name: string): T {
    return JSON.parse(readFileSync(resolve(root, name), 'utf-8')) as T
}

// A team saved in the site's preset format (src/test/teams; the first team of the file).
export function readTeam(name: string): Team {
    const presets = JSON.parse(
        readFileSync(resolve(process.cwd(), 'src/test/teams', name), 'utf-8')
    ) as Team[]
    return presets[0]
}

// Loads every data file once; the charts of all difficulties go into the one map (their IDs differ).
export function loadSiteDatabase() {
    if (isLoaded) return

    const charts = Object.assign(
        {},
        ...readdirSync(resolve(root, 'charts')).map((file) => readDatabaseFile(`charts/${file}`))
    )

    loadDatabase({
        cards: readDatabaseFile('cards.json'),
        accessories: readDatabaseFile('accessories.json'),
        characters: readDatabaseFile('characters.json'),
        charts,
        game: readDatabaseFile('game.json'),
    })

    isLoaded = true
}
