/**
 * Vorlagen-Bibliothek. Damit das Anlegen eines Wochenendes keine Fleißarbeit ist.
 * Jede der sieben metric_type-Varianten ist mehrfach vertreten.
 */

export const TEMPLATES = [
  // --- Basketball ----------------------------------------------------------
  { title: '200 Dreier treffen', category: 'Basketball', metric: 'hit_rate', target: 200, unit: 'Treffer' },
  { title: '100 Freiwürfe am Stück', category: 'Basketball', metric: 'streak', target: 100, unit: 'Freiwürfe' },
  { title: 'Jeder 10 Korbleger', category: 'Basketball', metric: 'per_person', target: 10, unit: 'Korbleger' },
  { title: 'Zusammen 500 Körbe', category: 'Basketball', metric: 'cumulative', target: 500, unit: 'Körbe' },

  // --- Fußball -------------------------------------------------------------
  { title: '300 Elfmeter verwandeln', category: 'Fußball', metric: 'hit_rate', target: 300, unit: 'Treffer' },
  { title: '100 Mal Ballhochhalten am Stück', category: 'Fußball', metric: 'streak', target: 100, unit: 'Kontakte' },
  { title: 'Zusammen 1000 Pässe', category: 'Fußball', metric: 'cumulative', target: 1000, unit: 'Pässe' },
  { title: 'Jeder trifft aus 16 Metern', category: 'Fußball', metric: 'per_person', target: 1, unit: 'Tor' },

  // --- Dart ----------------------------------------------------------------
  { title: '50 Bullseyes werfen', category: 'Dart', metric: 'hit_rate', target: 50, unit: 'Bullseyes' },
  { title: 'Zusammen 10.000 Punkte werfen', category: 'Dart', metric: 'cumulative', target: 10000, unit: 'Punkte' },
  { title: 'Jeder wirft ein 180er', category: 'Dart', metric: 'per_person', target: 1, unit: '180er' },
  { title: '301 ohne Fehlwurf auschecken', category: 'Dart', metric: 'binary', target: null, unit: null },

  // --- Bowling -------------------------------------------------------------
  { title: 'Zusammen 1000 Pins umwerfen', category: 'Bowling', metric: 'cumulative', target: 1000, unit: 'Pins' },
  { title: '20 Strikes sammeln', category: 'Bowling', metric: 'hit_rate', target: 20, unit: 'Strikes' },
  { title: 'Jeder mindestens ein Strike', category: 'Bowling', metric: 'per_person', target: 1, unit: 'Strike' },
  { title: '5 Strikes in Serie', category: 'Bowling', metric: 'streak', target: 5, unit: 'Strikes' },

  // --- Tischtennis ---------------------------------------------------------
  { title: '200er Ballwechsel schaffen', category: 'Tischtennis', metric: 'streak', target: 200, unit: 'Kontakte' },
  { title: 'Zusammen 50 Sätze spielen', category: 'Tischtennis', metric: 'cumulative', target: 50, unit: 'Sätze' },
  { title: 'Jeder gewinnt einen Satz', category: 'Tischtennis', metric: 'per_person', target: 1, unit: 'Satz' },
  { title: '30 Aufschlag-Asse', category: 'Tischtennis', metric: 'hit_rate', target: 30, unit: 'Asse' },

  // --- Laufen / Ausdauer ---------------------------------------------------
  { title: 'Zusammen einen Marathon laufen', category: 'Ausdauer', metric: 'cumulative', target: 42.2, unit: 'km' },
  { title: 'Jeder 5 km am Stück', category: 'Ausdauer', metric: 'per_person', target: 5, unit: 'km' },
  { title: 'Zusammen 5000 Treppenstufen', category: 'Ausdauer', metric: 'cumulative', target: 5000, unit: 'Stufen' },
  { title: '60 Minuten Dauerlauf ohne Pause', category: 'Ausdauer', metric: 'duration', target: 3600, unit: 'Sekunden' },
  { title: 'Zusammen 3 Stunden radeln', category: 'Ausdauer', metric: 'duration', target: 10800, unit: 'Sekunden' },

  // --- Fitness -------------------------------------------------------------
  { title: 'Zusammen 1000 Liegestütze', category: 'Fitness', metric: 'cumulative', target: 1000, unit: 'Liegestütze' },
  { title: 'Jeder 20 Klimmzüge', category: 'Fitness', metric: 'per_person', target: 20, unit: 'Klimmzüge' },
  { title: 'Zusammen 30 Minuten Plank', category: 'Fitness', metric: 'duration', target: 1800, unit: 'Sekunden' },
  { title: '100 Burpees am Stück', category: 'Fitness', metric: 'streak', target: 100, unit: 'Burpees' },
  { title: 'Jeder 100 Kniebeugen', category: 'Fitness', metric: 'per_person', target: 100, unit: 'Kniebeugen' },

  // --- Essen ---------------------------------------------------------------
  { title: 'Zusammen 10 Pizzen schaffen', category: 'Essen', metric: 'cumulative', target: 10, unit: 'Pizzen' },
  { title: 'Jeder probiert etwas Neues', category: 'Essen', metric: 'per_person', target: 1, unit: 'Gericht' },
  {
    title: 'Eissorten-Tour',
    category: 'Essen',
    metric: 'checklist',
    target: null,
    unit: 'Sorten',
    checklistItems: ['Vanille', 'Schoko', 'Pistazie', 'Stracciatella', 'Zitrone', 'Mango', 'Salted Caramel', 'Etwas Ausgefallenes'],
  },
  { title: 'Ein 3-Gänge-Menü selbst kochen', category: 'Essen', metric: 'binary', target: null, unit: null },
  { title: 'Zusammen 100 Chicken Wings', category: 'Essen', metric: 'cumulative', target: 100, unit: 'Wings' },

  // --- Gaming --------------------------------------------------------------
  { title: 'Minecraft durchspielen ohne Tod', category: 'Gaming', metric: 'binary', target: null, unit: null },
  { title: 'Zusammen 50 Runden Mario Kart', category: 'Gaming', metric: 'cumulative', target: 50, unit: 'Runden' },
  { title: '10 Siege in Folge', category: 'Gaming', metric: 'streak', target: 10, unit: 'Siege' },
  { title: 'Zusammen 6 Stunden zocken', category: 'Gaming', metric: 'duration', target: 21600, unit: 'Sekunden' },
  { title: 'Jeder gewinnt ein Rennen', category: 'Gaming', metric: 'per_person', target: 1, unit: 'Sieg' },

  // --- Kreativ -------------------------------------------------------------
  {
    title: '12 Foto-Motive sammeln',
    category: 'Kreativ',
    metric: 'checklist',
    target: null,
    unit: 'Motive',
    checklistItems: [
      'Sonnenaufgang',
      'Gruppenbild mit Fremden',
      'Etwas Rotes',
      'Spiegelung im Wasser',
      'Ein Tier',
      'Schatten-Kunst',
      'Sprungfoto',
      'Von ganz oben',
      'Von ganz unten',
      'Schwarz-Weiß',
      'Etwas Kaputtes',
      'Sonnenuntergang',
    ],
  },
  { title: 'Zusammen einen Song schreiben', category: 'Kreativ', metric: 'binary', target: null, unit: null },
  { title: 'Jeder zeichnet ein Porträt', category: 'Kreativ', metric: 'per_person', target: 1, unit: 'Bild' },
  { title: '50 Gruppenselfies', category: 'Kreativ', metric: 'cumulative', target: 50, unit: 'Selfies' },
  {
    title: 'Team-Video drehen',
    category: 'Kreativ',
    metric: 'checklist',
    target: null,
    unit: 'Schritte',
    checklistItems: ['Drehbuch', 'Drehen', 'Schneiden', 'Musik drunter', 'Premiere schauen'],
  },
];

export const TEMPLATE_CATEGORIES = [...new Set(TEMPLATES.map((t) => t.category))];

/** Vorschläge für das Einheiten-Feld im Challenge-Formular. */
export const UNIT_SUGGESTIONS = [
  'Treffer', 'Körbe', 'Tore', 'Punkte', 'Pins', 'Sätze', 'km', 'Meter', 'Stufen',
  'Liegestütze', 'Klimmzüge', 'Kniebeugen', 'Runden', 'Siege', 'Pizzen', 'Wings',
  'Fotos', 'Selfies', 'Stück',
];

export const CATEGORY_SUGGESTIONS = [
  ...TEMPLATE_CATEGORIES, 'Sport', 'Musik', 'Wandern', 'Sonstiges',
];
