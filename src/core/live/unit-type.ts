import { cards, game } from '../../database'

// A card's unit type for member tags: her girl's (card.character, her base unit type), or for a few
// cards a type of their own whose tags replace her girl's (unit_m.sub_unit_type_id;
// common/model/unit_type.lua isMemberOf: sub_unit_type_id or unit_type.id).
export function tagType(cardId: number) {
    return game.cards[cardId]?.type ?? cards.get(cardId)?.character ?? 0
}

export function tagsOf(cardId: number): number[] {
    return game.girls[tagType(cardId)] || []
}
