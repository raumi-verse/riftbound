"use strict";
// Your own cards in other languages (custom.html): what a card says there besides its texts (types, keywords and their
// reminders, tags), the fonts, and how large they're set. Chinese, Korean and French are the game's own words (words.js,
// written by sync.py from OpenRift). There are no Japanese cards, but Riot's Japanese articles (playriftbound.com/ja-jp: how
// to play, the Origins FAQ, the Radiance rules and errata) use most of the game's words; the few others are ours.
// Needs words.js, cards.js and cardtext.js, before face.js.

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

// Japanese: keyword -> [name, its reminder right after it, the one at the end of a sentence], as words.js has the others.
// Action, Reaction, Hidden, Ganking, Vision and Buff are explained as Riot does; the other reminders are ours, in Riot's words.
// No article names these yet, so their names are ours too: Add, Ambush, Backline, Burn, Deflect, Empowered, Flow, Hunt, Level,
// Predict, Quick-Draw, Repeat, Tank, Temporary, Unique
const JA = {
  accelerate: ["加速", "追加コストとして:rb_energy_1: :rb_rune_fury:を支払うと、準備状態で場に入る。", "追加コストとして:rb_energy_1: :rb_rune_fury:を支払うと、それは準備状態で場に入る。"],
  action: ["アクション", "自分のターン中またはショーダウン時にプレイ", null], add: ["追加", null, "リソースを追加するスキルにはリアクションできない。"],
  ambush: ["奇襲", "自分のユニットがいるバトルフィールドに[リアクション]としてプレイできる。", null],
  assault: ["アサルト", "攻撃者である間、+1 :rb_might:。", "それが攻撃者である間、+1 :rb_might:。"], backline: ["後衛", "戦闘ダメージを最後に割り振られる。", "それは戦闘ダメージを最後に割り振られる。"],
  buff: ["バフ", null, "バフを持っていない場合、+1 :rb_might:のバフを受ける。"], burn: ["燃焼", null, "自分のメインデッキの一番上から1枚のカードをトラッシュに置く。"], deathknell: ["死の鐘音", null, "このカードが倒された時、効果を獲得する。"],
  deflect: ["偏向", "対戦相手がこのカードをスペルやスキルの対象に選択するには、:rb_rune_rainbow:を支払う必要がある。", "対戦相手がそれをスペルやスキルの対象に選択するには、:rb_rune_rainbow:を支払う必要がある。"],
  deploy: ["配置", "バトルフィールドにのみプレイできる。対戦相手がここを占領した時、このカードをキルする。", null], disarm: ["武装解除", "このカードが攻撃する時、ここの敵ユニット1体にこのターン中、−1 :rb_might:。", null],
  empower: ["強化", ":rb_energy_1:：このカードを強化する。強化されていない場合のみ使用可能。", null], empowered: ["強化状態", null, null], equip: ["装着", ":rb_energy_1:：自分がコントロールするユニット1体に装着する。", null],
  flow: ["流転", "流転コストを支払って、自分のトラッシュからプレイしてもよい。その後、このカードを追放する。", null], ganking: ["ガンク", "このユニットはバトルフィールド間を移動できる。", "それはバトルフィールド間を移動できる。"],
  hidden: ["隠密", "今:rb_rune_rainbow:を支払って隠し、後で:rb_energy_0:でリアクション", null], hunt: ["狩猟", "このカードが征服または占領した時、1 XPを獲得する。", null], legion: ["軍団", null, "このターンに他のカードをプレイしていた場合、効果を獲得する。"], level: ["レベル", null, null],
  mighty: ["マイティー", null, "5以上の:rb_might:を持つユニットは「マイティー」になる。"], predict: ["予知", null, "自分のメインデッキの一番上のカードを見る。そのカードをリサイクルしてもよい。"], "quick-draw": ["早撃ち", "[リアクション]を持つ。このカードをプレイする時、自分がコントロールするユニット1体に装着する。", null],
  reaction: ["リアクション", "いつでもプレイ可能。スペルやスキルの解決前も含む。", null], repeat: ["反復", "追加コストを支払うと、このスペルの効果を繰り返すことができる。", null], shield: ["シールド", "防衛者である間、+1 :rb_might:。", "それが防衛者である間、+1 :rb_might:。"],
  "show off": ["見せびらかす", null, null], stun: ["スタン", null, "このターン中、戦闘ダメージを与えない。"], tank: ["タンク", "戦闘ダメージを最初に割り振られる。", "それは戦闘ダメージを最初に割り振られる。"],
  temporary: ["束の間", "コントローラーの開始フェーズの開始時、得点の前にこのカードをキルする。", "コントローラーの開始フェーズの開始時、得点の前にそれをキルする。"], unique: ["ユニーク", "この名前のカードはデッキに1枚しか入れられない。", null],
  vision: ["予見", "このカードをプレイする時、自分のメインデッキの一番上のカードを見る。そのカードをリサイクルしてもよい。", null], weaponmaster: ["ウェポンマスター", "このカードをプレイする時、自分の装備1つを:rb_rune_rainbow:少ないコストでこのカードに[装着]してもよい。装着済みでもよい。", null],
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
  ja: [["When I conquer", "このカードが征服した時、"], ["When you conquer here", "このバトルフィールドを征服した時、"], ["When you conquer", "自分が征服した時、"], ["When I hold", "このカードが占領した時、"], ["When you hold here", "このバトルフィールドを占領した時、"], ["When you hold", "自分が占領した時、"], ["When I attack", "このカードが攻撃する時、"], ["When I defend", "このカードが防御する時、"], ["When you play me", "このカードをプレイする時、"], ["When you play this", "このカードをプレイする時、"], ["When you play", "…をプレイする時、"], ["When I die", "このカードが倒された時、"], ["When I move", "このカードが移動した時、"], ["While", "…の間、"], ["At the start of", "…の開始時、"], ["At the end of", "…の終了時、"], ["Beginning Phase", "開始フェーズ"], ["If you do", "そうした場合、"], ["if there are", "…がいれば"], ["Choose one", "以下から1つ選ぶ："], ["Choose", "…を選ぶ"], ["As an additional cost to play this", "このカードをプレイする追加コストとして、"], ["additional cost", "追加コスト"], ["energy cost", "エネルギーコスト"], ["power cost", "パワーコスト"], ["ignoring", "…を無視して"], ["cost", "コスト"], ["pay", "…を支払う"], ["spend", "…を消費する"], ["You may", "…してもよい"], ["can't", "…できない"],
    ["this turn", "このターン中"], ["each turn", "各ターン"], ["turn", "ターン"], ["for each", "…1つにつき"], ["equal to", "…と同量の"], ["up to", "最大…"], ["any number of", "好きな数の"], ["or more", "…以上"], ["or less", "…以下"], ["less", "…少ない"], ["you score", "1ポイントを獲得する"], ["score", "得点する"], ["point", "ポイント"], ["friendly unit", "味方ユニット"], ["enemy unit", "敵ユニット"], ["friendly", "味方の"], ["enemy", "敵の"], ["opponent", "対戦相手"], ["player", "プレイヤー"], ["you control", "自分がコントロールする"], ["owner", "所有者"], ["token unit", "トークンユニット"], ["unit token", "ユニットトークン"], ["token", "トークン"], ["unit", "ユニット"], ["spell", "スペル"], ["ability", "スキル"], ["abilities", "スキル"], ["gear", "ギア"], ["Equipment", "装備"], ["battlefield", "バトルフィールド"], ["base", "ベース"], ["location", "ロケーション"], ["hand", "手札"], ["trash", "トラッシュ"], ["Main Deck", "メインデッキ"], ["your deck", "自分のデッキ"], ["card", "カード"], ["domain", "ドメイン"], ["rune", "ルーン"], ["Might", "マイト"], ["Gold", "ゴールド"], ["Recruit", "リクルート"], ["Mech", "メカ"], ["Bird", "鳥"], ["Poro", "ポロ"],
    ["enters? ready", "準備状態で場に入る"], ["Ready", "準備状態にする"], ["exhausted", "待機状態の"], ["exhaust", "待機状態にする"], ["Draw", "カードを1枚引く"], ["Discard", "1枚破棄する"], ["Deal", "…に1ダメージを与える"], ["damage", "ダメージ"], ["Kill", "…をキルする"], ["dies?", "倒される"], ["Heal", "回復する"], ["Counter", "打ち消す"], ["Give", "…を付与する"], ["gain", "…を獲得する"], ["Buff", "バフを付与する"], ["Play", "プレイする"], ["Move", "移動させる"], ["Recall", "リコールする"], ["Return", "…に戻す"], ["Banish", "追放する"], ["Recycle", "リサイクルする"], ["Channel", "…を展開する"], ["Reveal", "開示する"], ["Look at", "…を見る"], ["Attach", "装着する"], ["have", "…を持つ"], ["the top", "一番上から1枚の"], ["the rest", "他のカード"], ["another", "別の"], ["other", "他の"], ["all", "すべての"], ["each", "各"], ["next", "次の"], ["the same", "同じ"], ["different names", "名前の異なる"], ["different", "異なる"], ["any domain", "任意のドメインの"], ["combat", "戦闘"], ["instead", "代わりに"], ["Then", "その後、"], ["here", "ここの"], ["also", "…でもある"], ["Use only to", "…にのみ使用可能"]],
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
    else if (t) t = t.replace(/[+−-]1(?!\d)/.test(t) ? /([+−-])1(?!\d)/ : /()\b1(?!\d)/, `$1${n}`);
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
      else if (!(arrow && /^(action|reaction)$/.test(key))) { const l = reminderIn(k, lang, { ...how, late: !/(\b(I|me)\b|我|これ|私|このカード|이 카드)[^.。]*$/.test(line.slice(0, m.index)) }); if (l) late.push(l); }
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
