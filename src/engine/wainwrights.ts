/**
 * The Wainwrights: the 214 fells that Alfred Wainwright gave a chapter to in the seven books of his
 * Pictorial Guide to the Lakeland Fells (1955–66). To anyone who walks in the Lake District a fell
 * is "a Wainwright" or it is not, and which book it is in says which part of the district it
 * stands in. Names, books and heights only: the guides themselves are still in copyright.
 */
export const WAINWRIGHT_BOOKS = ['The Eastern Fells', 'The Far Eastern Fells', 'The Central Fells', 'The Southern Fells', 'The Northern Fells', 'The North Western Fells', 'The Western Fells'];

/** Book by book: each fell and its height in metres. */
const FELLS = [
  'Helvellyn 950,Nethermost Pike 891,Catstycam 890,Raise 883,Fairfield 873,White Side 863,Dollywaggon Pike 858,Great Dodd 857,Stybarrow Dodd 843,St Sunday Crag 841,Hart Crag 822,Dove Crag 792,Watson\'s Dodd 789,Red Screes 776,Great Rigg 766,Hart Side 756,Seat Sandal 736,Clough Head 726,Birkhouse Moor 718,Sheffield Pike 675,High Pike 656,Middle Dodd 654,Little Hart Crag 637,Birks 622,Heron Pike 612,Hartsop above How 570,Great Mell Fell 537,High Hartsop Dodd 519,Low Pike 508,Little Mell Fell 505,Stone Arthur 500,Gowbarrow Fell 481,Nab Scar 450,Glenridding Dodd 442,Arnison Crag 433',
  'High Street 828,High Raise 802,Rampsgill Head 792,Thornthwaite Crag 784,Kidsty Pike 780,Harter Fell 778,Caudale Moor 763,Mardale Ill Bell 760,Ill Bell 757,The Knott 739,Kentmere Pike 730,Froswick 720,Branstree 713,Yoke 706,Gray Crag 699,Rest Dodd 696,Loadpot Hill 671,Wether Hill 670,Tarn Crag 664,Place Fell 657,Selside Pike 655,Grey Crag 638,Hartsop Dodd 618,Shipman Knotts 587,The Nab 576,Angletarn Pikes 567,Brock Crags 561,Arthur\'s Pike 533,Bonscale Pike 524,Sallows 516,Beda Fell 509,Wansfell 488,Sour Howes 483,Steel Knotts 432,Hallin Fell 388,Troutbeck Tongue 364',
  'High Raise 762,Sergeant Man 736,Harrison Stickle 736,Ullscarf 726,Thunacar Knott 723,Pike of Stickle 709,Pavey Ark 700,Loft Crag 680,High Seat 608,Bleaberry Fell 590,Sergeant\'s Crag 571,Steel Fell 553,Tarn Crag 550,Blea Rigg 541,Calf Crag 537,High Tove 515,Eagle Crag 525,Armboth Fell 479,Raven Crag 461,Great Crag 450,Gibson Knott 420,Grange Fell 415,Helm Crag 405,Silver How 395,Walla Crag 376,High Rigg 357,Loughrigg Fell 335',
  'Scafell Pike 978,Sca Fell 964,Great End 910,Bowfell 902,Esk Pike 885,Crinkle Crags 859,Lingmell 807,Coniston Old Man 803,Swirl How 802,Brim Fell 796,Great Carrs 785,Allen Crags 785,Glaramara 783,Dow Crag 778,Grey Friar 773,Wetherlam 763,Slight Side 762,Pike o\' Blisco 709,Cold Pike 701,Harter Fell 654,Rossett Pike 651,Illgill Head 609,Seathwaite Fell 601,Rosthwaite Fell 551,Hard Knott 549,Whin Rigg 535,Green Crag 489,Lingmoor Fell 469,Black Fell 323,Holme Fell 317',
  'Skiddaw 931,Blencathra 868,Skiddaw Little Man 865,Carl Side 746,Long Side 734,Lonscale Fell 715,Knott 710,Bowscale Fell 702,Great Calva 690,Ullock Pike 690,Bannerdale Crags 683,Bakestall 673,Carrock Fell 663,High Pike 658,Great Sca Fell 651,Mungrisdale Common 633,Brae Fell 586,Meal Fell 550,Great Cockup 526,Souther Fell 522,Dodd 502,Longlands Fell 483,Binsey 447,Latrigg 367',
  'Grasmoor 852,Eel Crag 839,Grisedale Pike 791,Sail 773,Wandope 772,Hopegill Head 770,Dale Head 753,Robinson 737,Hindscarth 727,Whiteside 707,Scar Crags 672,Whiteless Pike 660,High Spy 653,Causey Pike 637,Maiden Moor 575,Ard Crags 581,Outerside 568,Knott Rigg 556,Lord\'s Seat 552,Whinlatter 517,Broom Fell 511,Barf 468,Barrow 455,Graystones 452,Catbells 451,Ling Fell 373,Sale Fell 359,Rannerdale Knotts 355,Castle Crag 298',
  'Great Gable 899,Pillar 892,Scoat Fell 841,Red Pike 826,Steeple 819,High Stile 807,Kirk Fell 802,Green Gable 801,Haycock 797,Red Pike 755,High Crag 744,Brandreth 715,Caw Fell 697,Grey Knotts 697,Seatallan 692,Fleetwith Pike 648,Base Brown 646,Starling Dodd 633,Yewbarrow 628,Great Borne 616,Haystacks 597,Middle Fell 582,Blake Fell 573,Lank Rigg 541,Gavel Fell 526,Crag Fell 523,Mellbreak 512,Hen Comb 509,Grike 488,Burnbank Fell 475,Low Fell 423,Buckbarrow 423,Fellbarrow 416',
];

/** What the map calls a top, where that is not what the book does. */
const ALSO: Record<string, string> = {
  theoldmanofconiston: 'conistonoldman',
  oldmanofconiston: 'conistonoldman',
  scafell: 'scafell',
  catstyecam: 'catstycam',
  catstycam: 'catstycam',
  littleman: 'skiddawlittleman',
  pikeofblisco: 'pikeoblisco',
  pikeostickle: 'pikeofstickle',
  stonycovepike: 'caudalemoor',
  baystones: 'wansfell',
  wansfellpike: 'wansfell',
  brundfell: 'grangefell',
  saintsundaycrag: 'stsundaycrag',
  loughrigg: 'loughriggfell',
  hallsfelltop: 'blencathra',
  saddleback: 'blencathra',
  whinlattertop: 'whinlatter',
  bessyboot: 'rosthwaitefell',
  blackcrag: 'blackfell',
  craghill: 'eelcrag',
  longtop: 'crinklecrags',
  brownhow: 'lingmoorfell',
  catbells: 'catbells',
  bowfell: 'bowfell',
  haystacks: 'haystacks',
  hartsopabovehow: 'hartsopabovehow',
};

/** Fells that share a name and are near enough in height to be mistaken: told apart by where they are. */
const WHERE: Record<string, [number, number]> = {
  'highpike:1': [54.47, -2.953],
  'highpike:5': [54.705, -3.06],
  'highraise:2': [54.513, -2.853],
  'highraise:3': [54.476, -3.113],
  'harterfell:2': [54.476, -2.83],
  'harterfell:4': [54.388, -3.205],
  'tarncrag:2': [54.466, -2.79],
  'tarncrag:3': [54.472, -3.069],
  'redpike:7a': [54.494, -3.337],
  'redpike:7b': [54.516, -3.303],
};

const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

interface Fell {
  book: number;
  height: number;
  at?: [number, number];
}
let index: Map<string, Fell[]> | null = null;

function fells(): Map<string, Fell[]> {
  if (index) return index;
  index = new Map();
  FELLS.forEach((list, b) => {
    for (const entry of list.split(',')) {
      const cut = entry.lastIndexOf(' ');
      const k = key(entry.slice(0, cut));
      const height = Number(entry.slice(cut + 1));
      const have = index!.get(k) ?? [];
      const at = WHERE[`${k}:${b + 1}`] ?? WHERE[`${k}:${b + 1}${have.some((f) => f.book === b + 1) ? 'b' : 'a'}`];
      have.push({ book: b + 1, height, ...(at ? { at } : {}) });
      index!.set(k, have);
    }
  });
  return index;
}

/**
 * Which of Wainwright's books a summit is in, if it is one of his 214: by its name, and where
 * the map gives its height, by that too (so that a shoulder or a namesake is not taken for it).
 */
export function wainwrightOf(p: { kind?: string; name?: string; lat: number; lon: number; ele?: number }): { book: number; title: string } | null {
  if (!p.name || (p.kind && p.kind !== 'peak')) return null;
  // The Lake District, and a little over.
  if (p.lat < 54.18 || p.lat > 54.78 || p.lon < -3.5 || p.lon > -2.62) return null;
  const k = key(p.name);
  let found = fells().get(ALSO[k] ?? k) ?? [];
  if (p.ele) found = found.filter((f) => Math.abs(f.height - p.ele!) <= 35);
  if (found.length > 1) {
    const far = (f: Fell) => (f.at ? Math.hypot(f.at[0] - p.lat, (f.at[1] - p.lon) * 0.58) : 1);
    found = [...found].sort((a, b) => far(a) - far(b)).slice(0, 1);
    // A namesake nowhere near either of them is neither.
    if (far(found[0]) > 0.06) return null;
  }
  const f = found[0];
  return f ? { book: f.book, title: WAINWRIGHT_BOOKS[f.book - 1] } : null;
}
