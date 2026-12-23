"use strict";
// Your own cards in other languages (custom.html): what a card says there besides its texts (types, keywords and their
// reminders, tags), the fonts, and how large they're set. Chinese, Korean and French are the game's own words (words.js,
// written by sync.py from OpenRift). There is no Japanese Riftbound: its words here are ours, with the card types as
// playriftbound.com/ja-jp calls them. Needs words.js, cards.js and cardtext.js, before face.js.

// types: a card's type as printed, by "supertype type"; size: the text's, for the English one's; lead: from line to line,
// in the text's size; big: banners and symbols, for the text's size. Measured on the game's cards; Japanese as the Korean.
// fonts: role -> [family, weight, where it comes from]; an italic without one of its own is slanted by the browser
const from = (pkg, version) => (w) => `https://cdn.jsdelivr.net/npm/@fontsource/${pkg}@${version}/${w}.css`;
const [NOTO_KR, PLEX_KR, NOTO_JP, PLEX_JP, NOTO_SC, NOTO_TC] = [from("noto-sans-kr", "5.3.2"), from("ibm-plex-sans-kr", "5.3.1"), from("noto-sans-jp", "5.3.2"), from("ibm-plex-sans-jp", "5.3.2"), from("noto-sans-sc", "5.3.2"), from("noto-sans-tc", "5.3.2")];
const CARD_LANGS = {
  en: { name: "English", code: "EN" },
  ja: { name: "日本語", code: "JP", size: 0.78, lead: 1.35, big: 1.12, notes: "（）",
    types: { Unit: "ユニット", Spell: "スペル", Gear: "ギア", Legend: "レジェンド", Battlefield: "バトルフィールド", "Champion Unit": "チャンピオンユニット", "Signature Unit": "シグネチャーユニット", "Signature Spell": "シグネチャースペル", "Signature Gear": "シグネチャーギア", "Token Unit": "トークンユニット", "Token Gear": "トークンギア", "Token Battlefield": "トークンバトルフィールド" },
    fonts: { title: ["Noto Sans JP", 800, NOTO_JP], subtitle: ["IBM Plex Sans JP", 600, PLEX_JP], narrow: ["IBM Plex Sans JP", 700, PLEX_JP], body: ["IBM Plex Sans JP", 500, PLEX_JP], flavour: ["IBM Plex Sans JP", 400, PLEX_JP] } },
  zh: { name: "简体中文", code: "SC", size: 0.86, lead: 1.4, big: 1.03, notes: "（）",
    types: { Unit: "单位", Spell: "法术", Gear: "装备", Legend: "传奇", Battlefield: "战场", "Champion Unit": "英雄单位", "Signature Unit": "专属单位", "Signature Spell": "专属法术", "Signature Gear": "专属装备", "Token Unit": "指示物单位", "Token Gear": "指示物装备", "Token Battlefield": "指示物战场" },
    fonts: { title: ["rb Names SC", 400, () => "fonts/names-zh.css"], subtitle: ["rb Names SC", 400, () => "fonts/names-zh.css"], narrow: ["rb Names SC", 400, () => "fonts/names-zh.css"], body: ["Noto Sans SC", 500, NOTO_SC], flavour: ["Noto Sans SC", 400, NOTO_SC] } },
  tc: { name: "繁體中文", code: "TC", size: 0.86, lead: 1.4, big: 1.03, notes: "（）",
    types: { Unit: "單位", Spell: "法術", Gear: "裝備", Legend: "傳奇", Battlefield: "戰場", "Champion Unit": "英雄單位", "Signature Unit": "專屬單位", "Signature Spell": "專屬法術", "Signature Gear": "專屬裝備", "Token Unit": "指示物單位", "Token Gear": "指示物裝備", "Token Battlefield": "指示物戰場" },
    fonts: { title: ["Noto Sans TC", 900, NOTO_TC], subtitle: ["Noto Sans TC", 700, NOTO_TC], narrow: ["Noto Sans TC", 700, NOTO_TC], body: ["Noto Sans TC", 500, NOTO_TC], flavour: ["Noto Sans TC", 400, NOTO_TC] } },
  ko: { name: "한국어", code: "KR", size: 0.74, lead: 1.35, big: 1.13, notes: "()",
    types: { Unit: "유닛", Spell: "주문", Gear: "도구", Legend: "전설", Battlefield: "전장", "Champion Unit": "챔피언 유닛", "Signature Unit": "시그니처 유닛", "Signature Spell": "시그니처 주문", "Signature Gear": "시그니처 도구", "Token Unit": "토큰 유닛", "Token Gear": "토큰 도구", "Token Battlefield": "토큰 전장" },
    fonts: { title: ["Noto Sans KR", 800, NOTO_KR], subtitle: ["IBM Plex Sans KR", 600, PLEX_KR], narrow: ["IBM Plex Sans KR", 700, PLEX_KR], body: ["IBM Plex Sans KR", 600, PLEX_KR], flavour: ["IBM Plex Sans KR", 400, PLEX_KR] } },
  fr: { name: "Français", code: "FR", notes: "()",
    types: { Unit: "Unité", Spell: "Sort", Gear: "Équipement", Legend: "Légende", Battlefield: "Champ de bataille", "Champion Unit": "Unité champion", "Signature Unit": "Unité signature", "Signature Spell": "Sort signature", "Signature Gear": "Équipement signature", "Token Unit": "Unité créée", "Token Gear": "Équipement créé", "Token Battlefield": "Champ de bataille créé" } },
};

// Japanese: keyword -> [name, its reminder right after it, the one at the end of a sentence], as words.js has the others
const JA = {
  accelerate: ["加速", "追加コストとして:rb_energy_1: :rb_rune_fury:を支払うと、レディ状態で登場する。", "追加コストとして:rb_energy_1: :rb_rune_fury:を支払うと、それはレディ状態で登場する。"],
  action: ["アクション", "自分のターンかショーダウン中にプレイできる。", null], add: ["追加", null, "リソースを加える能力にはリアクションできない。"],
  ambush: ["奇襲", "自分のユニットがいるバトルフィールドに[リアクション]としてプレイできる。", null],
  assault: ["強襲", "アタッカーである間、+1 :rb_might:。", "それがアタッカーである間、+1 :rb_might:。"], backline: ["後衛", "戦闘ダメージを最後に割り振られる。", "それは戦闘ダメージを最後に割り振られる。"],
  buff: ["バフ", null, "+1 :rb_might:のバフを持っていなければ、1つ与える。"], burn: ["燃焼", null, "メインデッキの上から1枚をトラッシュに置く。"], deathknell: ["断末魔", null, "倒された時、効果を得る。"],
  deflect: ["偏向", "相手がこれをスペルや能力の対象に選ぶには:rb_rune_rainbow:を支払う。", "相手がそれをスペルや能力の対象に選ぶには:rb_rune_rainbow:を支払う。"],
  deploy: ["展開", "バトルフィールドにのみプレイできる。相手がここをホールドした時、これを破壊する。", null], disarm: ["武装解除", "攻撃する時、ここの敵ユニット1体にこのターン中−1 :rb_might:。", null],
  empower: ["増強", ":rb_energy_1:：これを増強する。増強状態でない時だけ使える。", null], empowered: ["増強状態", null, null], equip: ["装備", ":rb_energy_1:：自分のユニット1体に装着する。", null],
  flow: ["流転", "流転コストを支払ってトラッシュからプレイできる。その後、追放する。", null], ganking: ["ギャンク", "バトルフィールドからバトルフィールドへ移動できる。", "それはバトルフィールドからバトルフィールドへ移動できる。"],
  hidden: ["潜伏", "今:rb_rune_rainbow:で伏せておき、後で:rb_energy_0:でリアクションできる。", null], hunt: ["狩猟", "征服かホールドをした時、1 XPを得る。", null], legion: ["軍団", null, "このターンに他のカードをプレイしていれば、効果を得る。"], level: ["レベル", null, null],
  mighty: ["剛力", null, ":rb_might:が5以上のユニットは剛力である。"], predict: ["予知", null, "メインデッキの一番上のカードを見る。それをリサイクルしてもよい。"], "quick-draw": ["早撃ち", "[リアクション]を持つ。プレイした時、自分のユニット1体に装着する。", null],
  reaction: ["リアクション", "スペルや能力の解決前でも、いつでもプレイできる。", null], repeat: ["反復", "追加コストを支払うと、このスペルの効果を繰り返せる。", null], shield: ["シールド", "ディフェンダーである間、+1 :rb_might:。", "それがディフェンダーである間、+1 :rb_might:。"],
  "show off": ["披露", null, null], stun: ["スタン", null, "このターン、戦闘ダメージを与えない。"], tank: ["タンク", "戦闘ダメージを最初に割り振られる。", "それは戦闘ダメージを最初に割り振られる。"],
  temporary: ["束の間", "コントローラーの開始フェイズの初め、得点の前にこれを破壊する。", "コントローラーの開始フェイズの初め、得点の前にそれを破壊する。"], unique: ["ユニーク", "この名前のカードはデッキに1枚しか入れられない。", null],
  vision: ["予見", "プレイした時、メインデッキの一番上のカードを見る。それをリサイクルしてもよい。", null], weaponmaster: ["武器の達人", "プレイした時、自分の装備品1つを:rb_rune_rainbow:少なく支払ってこれに[装備]してもよい。装着済みでもよい。", null],
};
const TAG_WORDS = {
  ja: { "Bandle City": "バンドルシティ", Bilgewater: "ビルジウォーター", Demacia: "デマーシア", Freljord: "フレヨルド", Icathia: "イカシア", Ionia: "アイオニア", Ixtal: "イシュタル", Kathkan: "カスカン", "Mount Targon": "ターゴン山", Noxus: "ノクサス", Piltover: "ピルトーヴァー", "Shadow Isles": "シャドウアイル", Shurima: "シュリーマ", "The Void": "ヴォイド", Zaun: "ゾウン",
    Bird: "鳥", Bomb: "爆弾", Cat: "猫", Demon: "悪魔", Dog: "犬", Dragon: "ドラゴン", Elite: "精鋭", Equipment: "装備品", Fae: "妖精", Mech: "メカ", Pirate: "海賊", Poro: "ポロ", Recruit: "新兵", Sentinel: "センチネル", Spider: "蜘蛛", Spirit: "精霊", Trifarian: "トリファリアン", Yordle: "ヨードル",
    Ahri: "アーリ", Akali: "アカリ", Akshan: "アクシャン", Ambessa: "アンベッサ", Anivia: "アニビア", Annie: "アニー", Aphelios: "アフェリオス", Ashe: "アッシュ", Azir: "アジール", Bard: "バード", Blitzcrank: "ブリッツクランク", Braum: "ブラウム", Caitlyn: "ケイトリン", Darius: "ダリウス", Diana: "ダイアナ", "Dr. Mundo": "ドクター・ムンド", Draven: "ドレイヴン", Ekko: "エコー", Evelynn: "イブリン", Ezreal: "エズリアル", Fiora: "フィオラ", Fizz: "フィズ", Galio: "ガリオ", Gangplank: "ガングプランク", Garen: "ガレン", Graves: "グレイブス", Heimerdinger: "ハイマーディンガー", Hwei: "フェイ", Illaoi: "イラオイ", Irelia: "イレリア", Ivern: "アイバーン", Janna: "ジャンナ", "Jarvan IV": "ジャーヴァンⅣ", Jax: "ジャックス", Jayce: "ジェイス", Jhin: "ジン", Jinx: "ジンクス", "Kai'Sa": "カイ＝サ", Karma: "カルマ", Karthus: "カーサス", Katarina: "カタリナ", Kayle: "ケイル", Kayn: "ケイン", Kennen: "ケネン", "Kha'Zix": "カ＝ジックス", "Kog'Maw": "コグ＝マウ", "K'Sante": "カ・サンテ", LeBlanc: "ルブラン", "Lee Sin": "リー・シン", Leona: "レオナ", Lillia: "リリア", Lucian: "ルシアン", Lulu: "ルル", Lux: "ラックス", Malzahar: "マルザハール", "Master Yi": "マスター・イー", Mel: "メル", "Miss Fortune": "ミス・フォーチュン", Mordekaiser: "モルデカイザー", Morgana: "モルガナ", Nami: "ナミ", Nasus: "ナサス", Neeko: "ニーコ", Nidalee: "ニダリー", Nilah: "ニーラ", Nocturne: "ノクターン", Orianna: "オリアナ", Ornn: "オーン", Poppy: "ポッピー", Pyke: "パイク", Qiyana: "キヤナ", "Rek'Sai": "レク＝サイ", Rell: "レル", "Renata Glasc": "レナータ・グラスク", Renekton: "レネクトン", Rengar: "レンガー", Riven: "リヴェン", Rumble: "ランブル", Seraphine: "セラフィーン", Sett: "セト", Shen: "シェン", Singed: "シンジド", Sivir: "シヴィア", Sona: "ソナ", Soraka: "ソラカ", Swain: "スウェイン", Syndra: "シンドラ", Taric: "タリック", Teemo: "ティーモ", Tryndamere: "トリンダメア", "Twisted Fate": "ツイステッド・フェイト", Udyr: "ウディア", Vayne: "ヴェイン", Vex: "ヴェックス", Vi: "ヴァイ", Viktor: "ビクター", Volibear: "ボリベア", Warwick: "ワーウィック", Xerath: "ゼラス", "Xin Zhao": "シン・ジャオ", Yasuo: "ヤスオ", Yone: "ヨネ", Yuumi: "ユーミ", Zed: "ゼド", Ziggs: "ジグス", Zilean: "ジリアン" },
  zh: { Bilgewater: "比尔吉沃特", Demacia: "德玛西亚", Freljord: "弗雷尔卓德", Ionia: "艾欧尼亚", Noxus: "诺克萨斯", Piltover: "皮尔特沃夫", Shurima: "恕瑞玛", Zaun: "祖安", Mech: "机械", Poro: "魄罗", Yordle: "约德尔人", Braum: "布隆" },
  tc: { Bilgewater: "比爾吉沃特", Demacia: "蒂瑪西亞", Freljord: "弗雷爾卓德", Ionia: "愛歐尼亞", Noxus: "諾克薩斯", Piltover: "皮爾托福", Shurima: "蘇瑞瑪", Zaun: "佐恩", Poro: "普羅", Yordle: "約德爾人", Braum: "布郎姆" },
  ko: { Bilgewater: "빌지워터", Demacia: "데마시아", Freljord: "프렐요드", Ionia: "아이오니아", Noxus: "녹서스", Piltover: "필트오버", Shurima: "슈리마", Zaun: "자운", Mech: "메크", Poro: "포로", Yordle: "요들", Braum: "브라움" },
};
// Words for whoever writes a translation, offered when the English text has them: Japanese only, by the first that fits
const TERMS = {
  ja: [["When I conquer", "征服した時、"], ["When I hold", "ホールドした時、"], ["When I attack", "攻撃する時、"], ["When I defend", "防御する時、"], ["When you play me", "プレイした時、"], ["When you play this", "これをプレイした時、"], ["When I die", "倒された時、"], ["When I move", "移動した時、"], ["While", "…の間、"], ["Choose one", "以下から1つ選ぶ —"], ["Choose", "…を選ぶ"], ["As an additional cost to play this", "これをプレイする追加コストとして、"],
    ["this turn", "このターン中"], ["for each", "…1つにつき"], ["if there are", "…がいれば"], ["or more", "…以上"], ["you score", "…点を得る"], ["score", "得点する"], ["point", "点"], ["friendly unit", "味方ユニット"], ["enemy unit", "敵ユニット"], ["friendly", "味方の"], ["enemy", "敵の"], ["opponent", "相手"], ["token unit", "トークンユニット"], ["unit token", "ユニットトークン"], ["token", "トークン"], ["unit", "ユニット"], ["spell", "スペル"], ["ability", "能力"], ["gear", "ギア"], ["battlefield", "バトルフィールド"], ["base", "ベース"], ["hand", "手札"], ["trash", "トラッシュ"], ["Main Deck", "メインデッキ"], ["your deck", "自分のデッキ"], ["domain", "ドメイン"], ["rune", "ルーン"],
    ["Draw", "…枚引く"], ["Discard", "…枚捨てる"], ["Deal", "…に…ダメージを与える"], ["Kill", "破壊する"], ["Ready", "レディにする"], ["exhaust", "消耗する"], ["Counter", "打ち消す"], ["Give", "与える"], ["Play", "プレイする"], ["Move", "移動させる"], ["Return", "戻す"], ["Banish", "追放する"], ["Recycle", "リサイクルする"], ["here", "ここの"], ["different names", "名前の異なる"], ["any domain", "あらゆるドメインの"], ["also", "…でもある"], ["Use only to", "…にのみ使える"]],
};

const RB_WORDS = { ...(window.WORDS || {}), ja: { kw: JA, champs: {} } };
const kwParts = (k) => { const [, base, n] = /^(.*?)(?: ?(\d+))?$/.exec(k.trim()); return [base, n || ""]; };
const kwBack = new Map(); // language -> {its word for a keyword: the English one}
// a keyword as typed, in any language, as the English one: "急速" -> "accelerate"
function englishKw(k) {
  const [base, n] = kwParts(k), low = base.toLowerCase();
  if (!kwBack.size) for (const [l, w] of Object.entries(RB_WORDS)) kwBack.set(l, new Map(Object.entries(w.kw).filter(([x]) => !/\d$/.test(x)).map(([x, [name]]) => [name.toLowerCase(), x])));
  if (RB_WORDS.en?.kw[low]) return [low, n];
  for (const m of kwBack.values()) if (m.has(low)) return [m.get(low), n];
  return [low, n];
}
// the keyword as lang prints it; one it has no word for stays as typed
function kwIn(k, lang) { const [en, n] = englishKw(k), name = RB_WORDS[lang]?.kw[en]?.[0]; return name ? `${name}${n ? ` ${n}` : ""}` : k; }
const typeIn = (kind, lang) => CARD_LANGS[lang]?.types?.[kind] || kind;
const straight = (t) => t.replace(/’/g, "'");
const tagIn = (t, lang) => (lang && lang !== "en" && (TAG_WORDS[lang]?.[straight(t)] || RB_WORDS[lang]?.champs?.[straight(t)])) || t;

// ---------- the reminders ----------

// where most cards' text at a sentence's end is about several units: the one about one
const ONE = {
  en: { shield: "+1 :rb_might: while it’s a defender.", assault: "+1 :rb_might: while it’s an attacker.", deflect: "Opponents must pay :rb_rune_rainbow: to choose it with a spell or ability." },
  zh: { shield: "如果它是防守方，则:rb_might:+1。", assault: "如果它是进攻方，则:rb_might:+1。" }, ko: { shield: "해당 유닛이 방어자인 동안 +1 :rb_might:을 획득합니다." },
};
// the reminder of a keyword in lang, with its number, cost and the card's domain; late: at the end of a sentence that says
// it of something else ("it" and not "I"). null: it has none
function reminderIn(k, lang, { late = false, cost = [], domains = [] } = {}) {
  const [en, n] = englishKw(k), kw = RB_WORDS[lang]?.kw || {}, pick = (e) => e && (late ? e[2] || e[1] : e[1]);
  if (en === "show off") return null; // says what to show, so another on every card
  const single = late && ONE[lang]?.[en];
  let t = single ? (n ? null : single) : pick(kw[`${en} ${n}`]) || (n && pick(kw[en]) ? null : pick(kw[en]));
  if (!t && n) { // for a number no card has: the text for 1
    t = single || pick(kw[en]);
    if (t && en === "deflect") t = t.replace(/:rb_rune_rainbow:/, () => Array(Number(n)).fill(":rb_rune_rainbow:").join(" "));
    else if (t) t = t.replace(/([+−-]|\b)1(?=\D|$)/, `$1${n}`);
  }
  if (!t) return null;
  if (en === "accelerate") t = t.replace(/:rb_rune_(?!rainbow)\w+:/g, domains.length === 1 ? `:rb_rune_${domains[0].toLowerCase()}:` : ":rb_rune_rainbow:");
  if ((en === "equip" || en === "empower") && cost.length) t = t.replace(/:rb_\w+:(?:\s*[和、]?\s*:rb_\w+:)*/, () => cost.map((c) => `:rb_${c}:`).join(" "));
  return t;
}
// A text with the reminders of its keywords, as the game's cards have them: after a keyword at the start of a line, else
// at the line's end. Each keyword once, none that already has its own, and no second bracket at a line's end
function explain(text, { lang = "en", domains = [] } = {}) {
  const seen = new Set(), [open, close] = CARD_LANGS[lang]?.notes || "()", KW = /(\[>>\] ?)?\[(\p{L}[\p{L} -]*?(?: ?\d+)?)((?: ?:rb_\w+?:)*)\](?: ?(\[>\]))?/gu;
  return (text || "").split(/(↵\n?|\n)/).map((line, i) => {
    if (i % 2) return line;
    let out = "", at = 0, lead = true, late = [];
    for (const m of line.matchAll(KW)) {
      const before = line.slice(at, m.index), [, joined, k, costs, arrow] = m, key = englishKw(k)[0], cost = [...costs.matchAll(/:rb_(\w+?):/g)].map((x) => x[1]), after = line.slice(m.index + m[0].length), own = /^\s*[(（]/.test(after), how = { lang, domains, cost };
      lead = lead && !joined && /^[\s,、，•-]*$/.test(before.replace(/[(（][^()（）]*[)）]/g, ""));
      out += before + m[0];
      at = m.index + m[0].length;
      if (seen.has(key)) continue;
      seen.add(key);
      if (own) continue;
      const t = !arrow && lead && !/^\s*(—|–|-)/.test(after) ? reminderIn(k, lang, how) : null;
      if (t) out += ` ${open}${t}${close}`;
      else if (!(arrow && /^(action|reaction)$/.test(key))) { const l = reminderIn(k, lang, { ...how, late: !/(\b(I|me)\b|我|これ|이 카드)[^.。]*$/.test(line.slice(0, m.index)) }); if (l) late.push(l); }
    }
    out += line.slice(at);
    return late.length && !/[)）]\s*$/.test(line) ? `${out.trimEnd()} ${open}${late.join(" ")}${close}` : out;
  }).join("");
}

// ---------- the languages of a card ----------
// tr: {ja: {name, text, flavour, tags, pic, table}}: what it says in other languages; what's left empty stays English.

function translated(v, lang) {
  if (!lang || lang === "en") return { ...v, lang: null };
  const t = v.tr?.[lang] || {};
  return { ...v, lang, name: t.name || v.name, text: t.text || v.text, flavour: t.flavour || v.flavour, tags: t.tags?.length ? t.tags : (v.tags || []).map((x) => tagIn(x, lang)), champion: v.champion ? tagIn(v.champion, lang) : v.champion };
}

// the fonts of a language, loaded with the characters a card needs (they come in slices): a promise, or null if all's here
const langDone = new Map(), langCss = new Map();
function langReady(lang, chars) {
  const fonts = CARD_LANGS[lang]?.fonts;
  if (!fonts) return null;
  const done = langDone.get(lang) || langDone.set(lang, new Set()).get(lang), fresh = [...new Set(chars)].filter((c) => c.trim() && !done.has(c)).join("");
  if (!fresh) return null;
  const specs = [...new Map(Object.values(fonts).map(([f, w, src]) => [`${w} 20px "${f}"`, src(w)]))];
  const css = (url) => langCss.get(url) || langCss.set(url, new Promise((ok) => { const l = Object.assign(document.createElement("link"), { rel: "stylesheet", href: url, onload: ok, onerror: ok }); document.head.append(l); })).get(url);
  return Promise.all(specs.map(async ([spec, url]) => { await css(url); await document.fonts.load(spec, fresh).catch(() => {}); })).then(() => { for (const c of fresh) done.add(c); });
}
