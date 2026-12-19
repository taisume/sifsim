import { CenterSkill } from '../database/Center'
import { calculateMemberStatus } from './live/points'
import { Team } from './Team'

// The team's points per attribute (smile, pure, cool), worked out the way the game client does
// (live/points.ts). The site's SI skills count for the song's attribute.
export function calculateTeamStat(
    team: Team,
    memoryGalleryBonus: number[],
    chartId: string,
    guestCenter: CenterSkill
) {
    const members = calculateMemberStatus(team, memoryGalleryBonus, guestCenter, chartId)
    return [0, 1, 2].map((j) => ({
        base: members.reduce((sum, member) => sum + member.points[j], 0),
    }))
}
