import { Accessory } from './Accessory'

// Who a skill applies to: [kind, value] rows. Kinds 1 (rarity), 2 (attribute, counted from 1) and 3 (unit
// type: the card's girl) match on any row of the kind; every kind 10 row (member tag, game.girls) must
// match (common/model/unit/skill_target.lua). A Param Sync looks at the member tags only.
export type Targets = [number, number][]

// What the game's scoring needs beyond the site's card and accessory data, from the game's own databases
// (public/database/game.json, written by src/database/update/game.mjs).
export type GameData = {
    // unit type (a girl's character id, or a card's own type) -> its member tags
    girls: Record<number, number[]>
    // card album number -> skill targets (Param Up, Param Sync), Chain partners, activation limit by level,
    // and for a few cards a unit type of their own whose member tags replace their girl's
    // (unit_m.sub_unit_type_id)
    cards: Record<number, { targets?: Targets; chain?: number[]; limit?: number[]; type?: number }>
    // accessory id -> skill targets, and how a Charge Spark accessory counts (by accessory level)
    accessories: Record<
        string,
        { targets?: Targets; spark?: { counts: number; every: number[]; limit: number[] } }
    >
    // accessories the site's accessories.json lacks, in its format
    extraAccessories: Record<string, Accessory>
}
