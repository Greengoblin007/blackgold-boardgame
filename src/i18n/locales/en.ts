// Inglés: los textos de la interfaz en inglés están en src/ui/i18n.ts (`en`) y las frases sueltas,
// escritas en el código; aquí solo va lo que no: los tableros traducidos.

import type { Locale } from './types';

const en: Locale = {
  keys: {},
  phrases: {},
  boards: {
    'oro-negro': {
      title: 'Black Gold',
      description: 'The world of oil: producing countries, tanker routes, refineries and the price of a barrel.',
      decks: { fortune: 'Market', council: 'Exploration' },
      names: {
        s00: 'Start', s01: 'Gabon', s02: 'Market', s03: 'Equatorial Guinea', s04: 'State Royalties', s05: 'Suez Canal',
        s06: 'Colombia', s07: 'Exploration', s08: 'Ecuador', s09: 'Argentina', s10: 'Customs', s11: 'Algeria', s12: 'Refining Plant',
        s13: 'Libya', s14: 'Nigeria', s15: 'Strait of Hormuz', s16: 'Azerbaijan', s17: 'Market', s18: 'Kazakhstan', s19: 'Oman',
        s20: 'Free Zone', s21: 'Mexico', s22: 'Exploration', s23: 'Venezuela', s24: 'Brazil', s25: 'Strait of Malacca',
        s26: 'Norway', s27: 'Canada', s28: 'Petrochemical Plant', s29: 'Russia', s30: 'To Customs!', s31: 'Kuwait', s32: 'Iraq',
        s33: 'Market', s34: 'United Arab Emirates', s35: 'Panama Canal', s36: 'Exploration', s37: 'United States',
        s38: 'Environmental Levy', s39: 'Saudi Arabia',
      },
      cards: {
        f01: 'A tanker takes you back to Start.',
        f02: 'You are invited to a producers’ summit in {square}. Head there.',
        f03: 'A pre-salt discovery in {square}: go and see it.',
        f04: 'You sign a gas deal in {square}. Head there.',
        f05: 'Your cargo goes through the {square}. Go there.',
        f06: 'Your tanker takes the nearest route. If it is owned, pay the owner double the toll.',
        f07: 'You take crude to the nearest plant. If it is owned, pay the owner {mult} times your dice roll.',
        f08: 'False alarm in the survey: go back {steps} squares.',
        f09: 'Cargo inspection. Go to Customs without passing Start.',
        f10: 'Export licence: get out of Customs free. Keep this card.',
        f11: 'The price of a barrel goes up: collect {amount}.',
        f12: 'Your tanker is held up in port: pay {amount}.',
        f13: 'Safety review of your facilities: pay {perHouse} per well and {perHotel} per refinery.',
        f14: 'You host the summit dinner: pay each player {amount}.',
        c01: 'The exploration campaign ends: back to Start.',
        c02: 'A gusher! Collect {amount}.',
        c03: 'Drilling rig rental: pay {amount}.',
        c04: 'Your licence deposit is returned: collect {amount}.',
        c05: 'A good lawyer gets you out of Customs. Keep this card.',
        c06: 'Missing export papers. Go to Customs without passing Start.',
        c07: 'You start a joint venture: each player pays you {amount}.',
        c08: 'You sell seismic data for a basin: collect {amount}.',
        c09: 'Dry well: pay {amount}.',
        c10: 'Pipeline maintenance: pay {perHouse} per well and {perHotel} per refinery.',
        c11: 'Crude turns up in a forgotten tank: collect {amount}.',
        c12: 'Lab analysis of samples: pay {amount}.',
        c13: 'You rent your platform to another company: collect {amount}.',
        c14: 'Second prize at the geologists’ conference: collect {amount}.',
      },
    },
  },
};
export default en;
