// Writes public/database/game.json: what the game's scoring needs that the site's card and accessory data
// lack (who a skill targets, Chain partners, activation limits, Charge Spark counting, the girls' member
// tags, the cards with a unit type of their own) and the accessories missing from accessories.json. It also checks that every card, accessory and
// chart header the site already has agrees with the game's data, and exits with code 1, listing them, if
// any does not: such a difference should be looked into, not silently patched. On 11 December 2026 there
// were none (card 3881, which the game's data lacks, is kept as it is).
//
// Usage: node src/database/update/game.mjs <sim_data.json> <unit.db_>
// sim_data.json is generated from the game client's own databases by the llsif project
// (tools/make_sim_data.py; its fields are described in that project's docs/data-files.md). unit.db_ is
// the game client's unit database (SQLite), read only, for what sim_data.json lacks.

import { readdirSync, readFileSync, writeFileSync } from 'fs'
import { DatabaseSync } from 'node:sqlite'
import { dirname } from 'path'
import { fileURLToPath } from 'url'
import { prettify } from './utils.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const databasePath = `${__dirname}/../../../public/database`

const LEVELS = 16
const SPARK = 2800
const CHAIN = 100
const PERCENT_EFFECTS = [2000, 2600] // Skill Rate Up, Param Up
// Levelling fodder: they look like Heal accessories in the data but are only fed to other accessories.
const LEVEL_UP_ITEMS = ['N EXP Accessory', 'R EXP Accessory', 'SR EXP Accessory']

const [simDataPath, unitDbPath] = process.argv.slice(2)
if (!simDataPath || !unitDbPath) {
    console.error('usage: node src/database/update/game.mjs <sim_data.json> <unit.db_>')
    process.exit(2)
}

const gameData = readJson(simDataPath)
const siteCards = readJson(`${databasePath}/cards.json`)
const siteAccessories = readJson(`${databasePath}/accessories.json`)
const siteCharts = Object.assign(
    {},
    ...readdirSync(`${databasePath}/charts`).map((file) =>
        readJson(`${databasePath}/charts/${file}`)
    )
)

const girls = Object.fromEntries(
    Object.entries(gameData.types).map(([id, girl]) => [id, girl.tags])
)
const unitsByAlbum = Object.fromEntries(
    Object.entries(gameData.cards).map(([unitId, card]) => [card.n, unitId])
)

const cards = {}
for (const [, card] of Object.entries(gameData.cards)) {
    const skill = card.skill
    if (!skill) continue

    const entry = {}
    if (skill.tg) entry.targets = skill.tg
    if (skill.t === CHAIN) entry.chain = chainMembers(card.char, skill.ttg || [])
    if (skill.lim) entry.limit = byLevel(skill.lim)
    if (Object.keys(entry).length) cards[card.n] = entry
}

// Cards with a unit type of their own (unit_m.sub_unit_type_id): its member tags replace their girl's
// (common/model/unit_type.lua isMemberOf: sub_unit_type_id or unit_type.id).
const unitDb = new DatabaseSync(unitDbPath, { readOnly: true })
const ownTypes = unitDb
    .prepare('SELECT unit_number, sub_unit_type_id FROM unit_m WHERE sub_unit_type_id IS NOT NULL')
    .all()
const tagsOfType = unitDb.prepare(
    'SELECT member_tag_id FROM unit_type_member_tag_m WHERE unit_type_id = ? ORDER BY member_tag_id'
)
for (const { unit_number: album, sub_unit_type_id: type } of ownTypes) {
    cards[album] = { ...cards[album], type }
    girls[type] ||= tagsOfType.all(type).map((row) => row.member_tag_id)
}
unitDb.close()

const accessories = {}
const extraAccessories = {}
for (const [id, accessory] of Object.entries(gameData.accessories)) {
    const entry = {}
    if (accessory.tg) entry.targets = accessory.tg
    if (accessory.e === SPARK) {
        entry.spark = {
            counts: accessory.te,
            every: byLevel(accessory.tv),
            limit: byLevel(accessory.sc || [0]),
        }
    }
    if (Object.keys(entry).length) accessories[id] = entry

    if (!siteAccessories[id] && !LEVEL_UP_ITEMS.includes(accessory.name)) {
        extraAccessories[id] = toSiteAccessory(accessory)
    }
}

const report = []
let mismatches = 0
for (const [album, siteCard] of Object.entries(siteCards)) {
    const unitId = unitsByAlbum[album]
    if (!unitId) {
        report.push(`card ${album}: not in the game's data (kept as it is)`)
        continue
    }
    const fix = compareCard(siteCard, gameData.cards[unitId])
    if (Object.keys(fix).length) {
        mismatches++
        report.push(`card ${album} differs; the game has: ${JSON.stringify(fix)}`)
    }
}

for (const [id, siteAccessory] of Object.entries(siteAccessories)) {
    const accessory = gameData.accessories[id]
    if (!accessory) {
        report.push(`accessory ${id}: not in the game's data (kept as it is)`)
        continue
    }
    // Compared over the levels the site lists (some SSR accessories stop at 14 there and agree on those).
    const fix = compareAccessory(
        siteAccessory,
        toSiteAccessory(accessory, siteAccessory.stats.length)
    )
    if (Object.keys(fix).length) {
        mismatches++
        report.push(`accessory ${id} differs; the game has: ${JSON.stringify(fix)}`)
    }
}

const livesByChart = {}
for (const live of Object.values(gameData.lives)) {
    if (live.chart) (livesByChart[live.chart] ||= []).push(live)
}
for (const [chartId, chart] of Object.entries(siteCharts)) {
    const lives = livesByChart[chartId]
    if (!lives) continue
    const { attr, group } = lives[0]
    if (lives.some((live) => live.attr !== attr || live.group !== group)) {
        report.push(
            `chart ${chartId}: the game's lives with it disagree with each other, left as it is`
        )
        continue
    }
    const fix = {}
    if (chart.attribute !== attr) fix.attribute = attr
    if (chart.group !== group) fix.group = group
    if (Object.keys(fix).length) {
        mismatches++
        report.push(
            `chart ${chartId} (${chart.title}) differs; the game has: ${JSON.stringify(fix)}`
        )
    }
}

writeFileSync(
    `${databasePath}/game.json`,
    prettify({ girls, cards, accessories, extraAccessories }) + '\n'
)

console.log(
    `${Object.keys(cards).length} cards and ${
        Object.keys(accessories).length
    } accessories with extra ` +
        `facts; ${
            Object.keys(extraAccessories).length
        } accessories added; ${mismatches} differences ` +
        `from the game's data.`
)
report.forEach((line) => console.log(line))
if (mismatches) process.exitCode = 1

function readJson(path) {
    return JSON.parse(readFileSync(path, 'utf-8'))
}

// The game's per-level lists stop where the value stops changing. The site's have one entry per level up
// to the top level (a card's own top skill level, 16 for accessories).
function byLevel(values, levels = LEVELS) {
    return [...Array(levels).keys()].map((i) => values[Math.min(i, values.length - 1)] ?? 0)
}

// The game keeps Skill Rate Up and Param Up as multipliers (1.12); the site keeps the percentage (12).
function effectValues(effectType, values) {
    if (!PERCENT_EFFECTS.includes(effectType)) return values
    return values.map((value) => Math.round((value - 1) * 10000) / 100)
}

// Every girl the Chain trigger names except the card's own, on the team or not (m_live/model/trigger/
// other_member.lua uses the game's whole girl list, like sif.sim.chain_members).
function chainMembers(own, wanted) {
    return Object.entries(gameData.types)
        .filter(([id, girl]) => +id !== own && matches(+id, girl.tags, wanted))
        .map(([id]) => +id)
        .sort((a, b) => a - b)
}

// Targets are [kind, value] pairs: kind 10 is a member tag, any other kind names one girl.
function matches(girl, tags, wanted) {
    return wanted.every(([kind, value]) => (kind === 10 ? tags.includes(value) : girl === value))
}

function toSiteAccessory(accessory, levels = accessory.n || LEVELS) {
    const owner = accessory.unit ? gameData.cards[accessory.unit] : undefined
    const level = (values) => byLevel(values, levels)
    return {
        character: owner ? owner.char : 0,
        stats: level(accessory.stats),
        skill: {
            trigger: {
                chances: level(accessory.p),
                values: level(accessory.tv.map((value) => value || 0)),
            },
            effect: {
                type: accessory.e,
                durations: level(accessory.d),
                values: effectValues(accessory.e, level(accessory.v)),
            },
        },
    }
}

function compareCard(site, card) {
    const fix = {}
    if (!same(site.stats, card.stats)) fix.stats = card.stats
    if (site.hp !== card.hp) fix.hp = card.hp
    if (site.attribute !== card.attr) fix.attribute = card.attr
    if (site.rarity !== card.rarity) fix.rarity = card.rarity

    const skill = card.skill
    if (skill && skill.e) {
        const levels = skill.n || 1
        const level = (values) => byLevel(values, levels)
        const trigger = {}
        if (site.skill.trigger.type !== skill.t) trigger.type = skill.t
        if (!same(site.skill.trigger.chances, level(skill.p))) trigger.chances = level(skill.p)
        if (!same(site.skill.trigger.values, level(skill.tv))) trigger.values = level(skill.tv)
        const effect = {}
        if (site.skill.effect.type !== skill.e) effect.type = skill.e
        if (!same(site.skill.effect.durations, level(skill.d))) effect.durations = level(skill.d)
        const values = effectValues(skill.e, level(skill.v))
        if (!same(site.skill.effect.values, values)) effect.values = values
        if (Object.keys(trigger).length || Object.keys(effect).length)
            fix.skill = { trigger, effect }
    }

    const [type, value, apply, extraType, extraValue] = card.center || []
    const center = {
        main: { type, value },
        extra: { apply, type: extraType, value: extraValue },
    }
    const siteCenter = site.center || { main: {}, extra: {} }
    if (
        siteCenter.main.type !== center.main.type ||
        siteCenter.main.value !== center.main.value ||
        (siteCenter.extra.apply || undefined) !== center.extra.apply ||
        (siteCenter.extra.type || undefined) !== center.extra.type ||
        (siteCenter.extra.value || undefined) !== center.extra.value
    ) {
        fix.center = center
    }
    return fix
}

function compareAccessory(site, game) {
    const fix = {}
    if (site.character !== game.character) fix.character = game.character
    if (!same(site.stats, game.stats)) fix.stats = game.stats
    if (!same(site.skill, game.skill)) fix.skill = game.skill
    return fix
}

function same(a, b) {
    return JSON.stringify(a) === JSON.stringify(b)
}
