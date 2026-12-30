import type { Match } from '../types';

/** Also stored as the opponent of an internal match: that column is required. */
export const INTERNAL_MATCH_TITLE = 'Trận nội bộ';

export function getMatchTitle(match: Pick<Match, 'type' | 'opponent'>): string {
  return match.type === 'Internal' ? INTERNAL_MATCH_TITLE : `vs ${match.opponent}`;
}
