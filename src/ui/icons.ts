/** Symbols and plain names for the kinds of place shown along a walk. */
import type { PoiKind } from '../engine/types';

export const POI_ICON: Record<PoiKind, string> = {
  peak: '▲',
  viewpoint: '◉',
  waterfall: '≋',
  historic: '♜',
  church: '✝',
  feature: '◆',
  beach: '〰',
  attraction: '★',
  pub: '🍺',
  cafe: '☕',
  restaurant: '🍴',
  shop: '🛒',
  tap: '🚰',
  picnic: '🧺',
  place: '⌂',
  water: '≈',
  wood: '♣',
  toilets: 'WC',
  parking: 'P',
  station: '🚆',
};

/** What to call a place when it has no name of its own, and the label shown after a named one. */
export const POI_LABEL: Partial<Record<PoiKind, string>> = {
  pub: 'pub',
  cafe: 'café',
  restaurant: 'restaurant',
  shop: 'shop',
  tap: 'Drinking water',
  picnic: 'Picnic site',
  toilets: 'Toilets',
  parking: 'Car park',
};
