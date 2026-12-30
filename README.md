# riftbound

My own Riftbound card browser: every card in one local file, a search box with a real query language, multi-key sorting
and grouping, in particular **each champion's legend, champion units and signatures together**. Around it: your
[collection](#collection) (scan cards with the phone), your [decks and games](#decks-and-games) with a points counter and
notes, synced between your devices and the [Tabletop Simulator table](#tabletop-simulator).

```sh
python3 sync.py            # pull all cards from OpenRift into web/cards.js (one request, a few seconds)
python3 sync.py --images   # also keep the card pictures in web/img/ for offline use
xdg-open web/index.html    # the page; nothing runs in the background
```

Hosted at https://rb.raumi.dev; a GitHub Action syncs the cards every Monday (or on "Run workflow").
Once opened there it also works offline (cards, icons and the pictures you've seen) and can be installed as an
app on a phone.
Card data and pictures come from [OpenRift](https://openrift.app)'s free API: every English printing, the promos too
(146 Nexus Night ones, regionals, bundles), with where each came from and its finishes. Piltover Archive had a fifth of
the promos; ids it gave that are gone now (`OGN-151b-Nexus`) live on as `aliases` in `cards.js`, and copies counted
under them move to the printing's id by themselves. A promo sharing its code with the plain card gets a suffix
(`UNL-001-Nexus`, `OGN-263-ReleaseOgn`), metal ones their finish too (`OGN-263-Prize-Metal`).
The other languages (Chinese, Traditional Chinese, French, Korean) come with them: a printing also printed in one has its
picture there, and one only a language has (Chinese-only promos, the Chinese Founders and Arcane sets) is a printing of
its own with the language in its id (`FND-196-zh`, `OGN-034-City202510-zh`), counted in that language.

## Searching

Press `/` to focus the search; **⋯ → Search syntax** is the full cheat sheet. The query is in the URL, so searches can be bookmarked.

The filter bar under the search has the everyday filters as the game's symbols: domains (any of / all of / within),
energy, type, rarity, plus legend (`for:`), keyword, set, sort and grouping. It only writes terms into the query
(`d:fury|chaos e:2|3 t:unit`), so a click is a start you can keep typing on; **Filters** hides it. The **⋯** menu has the list view, export and the syntax.

| query | gives |
|---|---|
| `group:champion` | every champion: legend, champion units, signatures, other cards with the tag |
| `champ:jinx` / `champ="lee sin"` | one champion's cards |
| `group:champion has:legend` | only champions that have a legend (`has:` filters groups, `is:` cards) |
| `group:champion has:(t:legend d:fury)` | champions whose legend is Fury |
| `champ:(t:legend d:calm)` | every card of the champions whose legend is Calm (no `group:` needed) |
| `for:(t:legend d:fury) t:unit e<=2` | cheap units any Fury legend may play |
| `for:jinx group:type` | everything a Jinx deck may play: her domains, neutral cards, her signatures, battlefields, nothing banned |
| `group:champion order:domain,-count` | sort the groups themselves (`sort:` orders the cards inside) |
| `d<=fury,chaos t:unit m>=5 sort:energy` | big units playable in a Fury/Chaos deck |
| `kw:accelerate e<=3` | cheap units with Accelerate |
| `o:/when you conquer/ sort:-might view:list` | rules text regex, list view |
| `(t:spell or t:gear) -d:fury r:epic` | or, brackets, not |
| `t:unit\|gear e:7+ kw:tank\|shield` | `a\|b` is any of them in any field, `7+` is 7 or more |
| `t:unit e:2..4 m>=4` | ranges: energy 2 to 4 |
| `id:ogn-270..280` / `id=OGN-007a` | printings by id: a range (with alt arts and variants), or one exactly |
| `r:showcase` | each card with a showcase printing, shown as that printing |
| `show:printings is:alt` | every alternate-art printing |

With no `sort:` the cards come in **your order**: as they're filed in the box (`fileOrder` in `web/settings.js`), or what you
pick under **change the default…** in the sort menu or **↕** on the Collection page; it's kept with your account, and the
filing list follows it too.

Click a card for its details: ←/→ step through the results, the champion's other cards are below. Hovering a
keyword shows its reminder text.

By default reprints, alternate arts, overnumbered, signature and metal prints of a card are folded into one entry
(the details show them all). A query is judged per printing, and the entry shows the first printing that matched.

**Export** (in the ⋯ menu) copies the results as names, as printing ids, or as a link that brings back exactly
this list (`id=OGN-275|SFD-207 …`), or downloads them as a CSV. A card's champion is the champion's tag; legends and units are linked by name.

## Goldfish

`goldfish.html` (**Goldfish** on the Decks page or a deck, rb.raumi.dev/goldfish): paste a deck (a Piltover deck
code, or `2 Name` lines with or without `Legend:` `Champion:` `MainDeck:` `Battlefields:` `Runes:` headers) and it plays
the deck alone 20 000 times, no opponent and **no card text**. It shows per turn:

- runes on the board, cost paid, how often all runes got used, nothing could be played, or a card had enough runes but
  not of its domain ("wrong domains"), and how often both domains are out
- per card, how often it can be played on each turn (hover: how often it's in hand, how often it was played)
- every split of the rune deck between the legend's two domains, best first, against yours

The deck is checked against the deck building rules first (40 cards with the champion, 3 copies, 3 signatures, 12 runes,
3 battlefields, the legend's domains) and kept in the URL, so a run can be bookmarked or shared.

Modelled: opening hand 4, mulligan (set aside up to 2 cards costing more than 3, draw as many, recycle them), 2 runes a
turn (+1 on the first turn going second), draw 1, the chosen champion playable from its zone, energy by exhausting a
rune, power by recycling a rune of the card's domain (it leaves the board). Each turn it plays the dearest cards it can
pay for. Not modelled: anything a card's text does (draw, ramp, cost changes), and which domain each power symbol of a
two-domain card needs (any of its domains pays). The numbers are in `web/settings.js` under `goldfish`; two rules there
aren't confirmed yet: whether the first player draws on turn 1, and whether one rune may be exhausted and then recycled
in the same turn.

## Collection

`collection.html` is the box: **Add cards**, **File**, **Spares**, **Timeline**, and how full each set is. A set opens its
printings on the search page (all, the ones you have, missing, with spares). There **± Counts** (or any filter on your
collection) puts − count + on every tile, for the printing it shows, with the language and foil that + adds beside it;
hover a card and press `+` or `−`. Otherwise tiles show a badge on cards you have, the card dialog counts per printing
and version, and the search knows your collection:
`own>=3` (copies in any printing), `own:0`, `ownp>=1 is:alt` (the alt arts you have), `is:owned`, `is:missing`, `sort:-own`;
and of the [spares](#collection): `spare>=1` (copies beyond a printing's playset, put aside or not; `sparep` of this printing alone), `aside>=1` (put aside),
`is:spare`, `is:playset` (a full playset of some printing; `-is:playset` what's short), `is:keep` (keeps every copy), `sort:-spare`.
The filter bar has the usual ones: cards you have, don't have, short of a playset or with spares, and sorting by copies or spares.
The CSV export has `own`, a column per version, `spare` and `aside`. Each printing is counted per language (English, Chinese, Traditional Chinese, French, Korean) and foil:
the language and ✦ Foil next to **± Counts** say which one the tiles' + means (and the scan's, where it can't tell), the card dialog has the `languages` of `web/settings.js` (`is:foil`, `is:english`, `is:chinese`, `is:traditional`, `is:french`, `is:korean`).
`lang:zh` finds what is printed in a language, `lang:zh -is:chinese` what you don't have in it. A set counts the printings in your `languages`,
and how many of them you have in each. A card is shown in the language you have it in, without copies in the one you add as; in the card dialog a tap
on a version shows it and makes + add it, for that card alone.
**Versions ›** in the card dialog shows every art of the card in each language it's printed in, with that language's picture,
foil or not, and − count + for exactly that version; a tap on a picture shows it. The same sheet chooses a deck's arts
in the builder and corrects a scanned card. A deck shows each card in the language its tile had when it was added, or the one
picked on that sheet (the deck's alone, not in the list or code), else the one you have it in. **Add cards**:

- **Scan**: on a phone, hold cards into the frame one after another. The art is compared with every printing's (`web/art.js`,
  made by `art.py`), in any language and with glare left out; only when that leaves a doubt is the collector line
  (`OGN • 030a/298`) or the name read. Printings with the same picture are told apart by their number, else marked to be checked.
  The language (English, Chinese, French, Korean) is told by comparing the text with the English picture and,
  if it isn't English, reading its script in the background; blurred or unsure, your choice counts and the line says so. Foil is yours to say (✦). After each card the pile it goes on is shown (domain, rarity). Every
  scanned card is a line of its own. **Check** turns the camera off and shows the list over the whole screen: what needs a look, or all
  in the order they are filed, each with the cards it goes between; a tap on a card's picture shows your scan beside it. After **Add all**, **File** keeps that list to tick off:
  what is filed moves to the end, holding a card (or a right click) corrects its printing, versions and count.
  The order: `fileOrder` in `web/settings.js`, then the legends each followed by its signatures, then the battlefields (`sort:file`). Each card beeps into a list
  you check before **Add all**. A card counts again after the frame was empty. Light, a photo, and typing the number are there too.
  Text recognition is [Tesseract.js](https://github.com/naptha/tesseract.js), loaded the first time it's needed and kept offline.
  Nothing learns from use, but a scan you correct (printing, language, taken off, or typed after it found nothing) is kept with its
  picture in this browser, under **Corrections**, to download and tune the scan with. `scanDebug: true` in `web/settings.js` shows what each frame gave.
- **Quick entry**: `ogn 42`, `OGN-042a x2`, `3x sfd 7`, `sfd r01 -1`, then a number alone for the same set; `zh`, `tc`, `fr`, `ko` and `foil` at the end for those.
  A card only another language has is found by its number alone (`fnd 196`).
- **Scan on OpenRift** (with an OpenRift key, see below): scan there, come back, and **N new on OpenRift** lists the cards for you
  to check and add; they go on the **File** list like scanned ones. Cards corrected there are changed here too, and cards taken
  off there are asked about. It compares with what OpenRift had the last time, so the two collections needn't be equal, and
  what one device took in isn't new on another. What you don't tick isn't offered again; undone on the timeline, it is.
- **Paste a list**: quick entries, printing ids, `3 Name` lines, a CSV with an `id` and an `own`/`count` column (this page's
  export) or Piltover Archive's collection export (`Variant Number`, `Quantity`, `Foil`, `Language`), or OpenRift's
  (`Card ID`, `Finish`, `Promo`, `Language`, `Quantity`), or a deck code; rows in a language this page doesn't have are left out and said; add to
  what you have or replace the counts, with a preview and undo. **Open a file** there, or drop a file anywhere on the page.

**Spares**: the box holds a playset of each printing (`playset` in `web/settings.js`: 3, legends and battlefields 1, runes 12), the best
copies first: English, English foil, Chinese, Chinese foil, or the foils of a language first, switched on the Spares list. Scanning says
**Spare** for a card beyond that, **File** lists those to put aside and what better copies push out of the box, and
**Spares** what is aside, what still has to come out, and copies it all as a list. Spares still count as yours; take off what's sold there.
**Keep every copy**, in a card's dialog or when changing an entry, turns it off for a card; tokens and Spiderling have it on.

**Timeline**: scans, filed cards, corrections, spares and counts on this device (not what other devices sync), each to undo or do
again by itself, whatever came after.

Where a printing is only made as foil, or never, it's counted as that by itself (`foil` from OpenRift's finishes); ✦ still overrides it,
and the Collection page offers to correct copies counted before.

## Rulings

A card whose text was changed has an **errata** badge (`is:errata`) and shows where the change is from; the text shown is the current
one. **Note a ruling** in the card's dialog keeps how something was ruled, with its source; notes sync like decks (`is:ruling`). A deck's
list marks both, and **Rulings** on a deck, or § while playing, lists them for its cards and finds any other. The community's
rulings are shown from [Joutes](https://www.joutes.app)' open API when a card is opened (so Joutes sees which; `rulingsSite` in
`web/settings.js` turns it off), asked for at most daily and readable offline for a week; **Save as my note** keeps one.

## Decks and games

`decks.html`: your decks, **pinned** ones (your main decks) on top, **archived** ones folded away with their games kept. A deck
takes a deck code or a list; saving a changed list makes a new version, and each version shows what changed, its record and a
**note** of yours: what's new in it, and why.
Per deck: the list across the page (as text in columns, or **Cards**: their pictures with counts; grouped and sorted as you
choose) with what you're missing, the cards you're considering for it,
then notes, versions, the record going first/second, by version and by opposing legend, and its games (filter by version,
opponent, first/second, tag); a tap on a game opens it, with the **History** of its points by turn if it was counted. **Play**, **Build**, **Log a game** and **Goldfish** are on top; pinning, archiving, tags,
copying the deck code (for Piltover Archive or the table) or the list, rulings, editing as text and deleting are under ⋯.
A deck's tags filter the Decks page. A deck's picture is its **cover**: the legend, or any printing of any card (tap the picture on the deck's
page); it's shown on the Decks and Play pages, the running game's bar, and behind your side of the counter.

**Building**: **New deck → Build one** (pick the legend), **Build** on a deck, or **Build a deck** in a legend's card dialog opens
the search page in deck mode (`?build=<deck>`): it only finds what the legend may play, and beside the results (below them on a
phone) is the deck, in three parts: the **main deck**, the **sideboard** and the cards you're **considering**, which aren't part of
the deck but stay with it from version to version.

- **Add**: tap a card. It goes to the part lit on the deck's head; − n + on the tile counts it there, and beside it `S2` or `?1`
  says what the others have. Hold the card, right-click it or press the `i` to read it. Enter in the search adds the card if it's the only one found.
- **Move**: every line of the deck has **M**, **S** and **?**, one tap for a copy to the main deck, the sideboard or the cards
  considered; held, or with Shift, for all copies. **↶** or Ctrl+Z takes back the last change.
- **Keys**, for the card under the mouse: `+` `−` a copy, `0`–`3` that many, `m` `s` `c` to a part, `i` to read it.
- The deck is **grouped** (type, energy, domain) and **sorted** (energy, name, might, domain, copies) as you choose, there and on its page.
- 3 of a card (main deck and sideboard together) and one of each battlefield are the limit, but the main deck, the 3
  battlefields and the sideboard's 10 can be exceeded while you build, and are red until you cut. Saving asks if the rules still object to something.
- The first champion unit of the legend's champion is the chosen champion; ★ picks another. The runes are split between the
  legend's domains, 6 and 6 to start. The picture button on a tile, in the list or in the card's dialog chooses which art each copy is.
- **This version** at the end shows what changed since the last one, with room for its note.

The build is a `draft` record, synced, so it goes on on another device; **Save** makes the deck or its next version (none if
only the cards considered changed), **Discard** throws it away.

`play.html` counts a game: pick the deck and the opposing legend by picture, then both sides' points split into **conquer**, **hold**
and **extra** (tap adds one, holding takes one off), turns, undo, best of 1 or 3, the opponent's half turned to face them (⇅) if the
phone lies between you; the screen stays on. The line above the buttons shows the last points, and a tap opens the **History**: every
point by turn with the score after it. At 8 (`playTarget`) **Finish** asks for the result, tags and notes and saves the game
to the deck's current version. A game played elsewhere can be logged by hand. While a game runs, a bar on the other pages leads back to it.

## Custom cards
Cards and tokens of your own, on the **Custom cards** page (Cards → ⋯). A card is its picture (chosen, dropped or pasted: the
whole face) and its values; without a picture rb draws one from the values, enough for a token, in fonts installed on your
computer (they stay there, only the picture is kept). You have to be logged
in: the sync server keeps the pictures, and **anybody with a picture's address can see it**, as everybody at a table loads it.

- **Drawn here** puts a card together from the values, your artwork and a frame. The artwork is moved by dragging and sized with
  the slider; **Art past its window** lets it run under the frame to the card's edge, and a **cut-out in front** (a picture with a
  transparent background, the same size as the artwork to lie exactly on it) reaches over the frame. Artwork and frames are kept
  on the sync server for you alone; only the finished picture has an address.
- **Frames** like the game's come with rb (`web/frames/`): one for every type and rarity, and for unit and gear tokens, picked by
  themselves. A changed file needs its new sum in `RB_FRAMES` (face.js; the tests say which). Frames of your own go before them:
  SVGs drawn elsewhere, whose layers' names say what goes where; the page lists the names, and gives a plain frame as an example. In Affinity: name the layers, put a sample text in each text layer, and export as SVG with the text kept
  as text. A frame can be for some rarities only; type and rarities are
  taken from its file's name (`Unit common uncommon.svg`), and several can be added at once. A new version of a frame can draw all its cards again.
- **Name bars** aren't pictures: the frame only says where they go, and rb draws the domain's colour, its engraved sign and the grain
  as sharp as the card. The band behind the flavour text grows with it
  and follows the border.
- **Export** saves the cards you choose, in as many copies as you say or as a deck has: **Sheets** is a PDF with nine to a page
  (A4 or Letter) and cutting marks, to print at 100%; **Print shop** a PNG each with 3 mm of bleed, at 830 dpi if the card is
  drawn here and its fonts are on this device; **Pictures** a PNG each with round, transparent corners; **Source** the values, artwork, frames
  and pictures in a ZIP.
- **The text** is set like the game's. Symbols go by short names, `:1:`, `:might:`, `:exhaust:`, `:rainbow:`, `:fury:`: typing `:` or `[`
  shows what there is, and Tab takes the first. They're kept as the game's data writes them (`:rb_rune_rainbow:`), as search and the
  table know them. `[Tank]` is a banner, `[Equip :1:]` one with its cost, `[Reaction][>]` one that
  points at what it does. `->` is the arrow and `{gear}` the grey box for a target that cards have since Legacy. Enter starts a
  paragraph, Shift + Enter (`↵`) only a new line, and lines that begin with `- ` are a list.
- **Explain the keywords** draws the game's reminder texts after the keywords (`explain` in `web/lang.js`): "I …" after one that begins a
  line, "it …" at the end of a sentence about something else. The card's own text stays as typed.
- A card can say something else in Japanese, Chinese, Korean and French, each with its own picture: a tab per language, the English
  above each field (or hidden, to practise), and for Japanese a closed **Word help** with words from the English text. Types, keywords and reminders are the game's own (`web/words.js`, written by `sync.py`);
  there are no Japanese cards, so its words in `web/lang.js` are those of Riot's Japanese articles, and ours where those have none. Fonts: Korean as on the game's cards (Noto Sans KR, IBM Plex Sans KR), Chinese
  names in Douyin Sans, the rest Noto Sans and IBM Plex Sans, loaded from jsdelivr when a card needs them.
- Without the game's fonts rb draws with free ones fitted to them (`web/fonts`, licence in `OFL.txt`); fonts installed on your
  computer come first, then the ones the server keeps for a group (see Passkeys).
- Text is set like on the game's cards (fonts, sizes in points, slanted boxes) if the fonts are installed on your computer:
  Arpona, Lorimer No 2 (also Condensed) and Bell Centennial. rb itself doesn't have them.
  Characters a demo version only has a logo for are taken from another font, and the form says which.
- **Set code** and **Number in the set** (`RUM`, `10/18`) are what a card drawn here says at the bottom left, and `set:rum` finds
  the set. Without them it says `CUS` and its number. In lists and on the table a card keeps its id, `CUS-004`.
- **Copyright** is a line of your own under the artist, empty if you like. `(c)` becomes ©, and the next card starts with the same.
- They're yours only, and a search leaves them out: `is:custom` finds them, **★ Custom** in the filters mixes them in.
- The builder offers them like other cards, for a legend of your own too. A deck with some has no deck code (those can't hold
  them); its list names them with their ids, `3 Short Fuse (CUS-004)`. They never count as missing.
- One that's in a deck or a game is only hidden when you take it out: the deck keeps it.
- On Tabletop Simulator: `rb deck` brings a deck's own cards along, `rb cards` all of yours for `spawn <name>`. The tokens
  ticked under a card come from its ✦ button there. A token set to come **instead of** one of the table's (Recruit, Buff, Gold, …)
  replaces it for you: every card's ✦ button you press brings yours, real cards' too. A deck can choose otherwise, under
  **Tokens** on its page: another of yours, or the table's. `rb deck` brings the deck's choice, `rb cards` goes back to what the tokens are set to.

## Sharing
A deck (⋯ → **Share…**) or the collection (**Share**), logged in:

- **A link**: anybody who has it sees the deck or the collection as it is when they open it, without an account, until you stop
  it. Of a deck that's its name, list, custom cards and tokens, never your notes, tags or games; of the collection every count, or only the copies
  you put aside as spares. Your account name is shown to people who are logged in.
- **To a friend**, by their account name: it waits on their Decks or Collection page until they add, dismiss or block. A deck
  they add is their own copy; sent again, it can become the next version of that copy.
- A deck's custom cards go along and become theirs, with new numbers. Taken again they're brought up to date, unless they
  changed them.
- So do the deck's own tokens, those that come instead of the table's in it. They stay with that deck: your friend's other
  decks keep the tokens they have, and what your friend chooses for their copy stays when it's brought up to date.
- A shared collection can be searched like the cards, narrowed to spares or to what you have less than a playset of, and copied as a list.

Whoever runs the server can read everybody's records in its database (only the OpenRift keys are sealed); there is no page for that.

## Sync

Everything above works in the browser alone. Logged in (the button in the header), the collection, decks and games sync
between your devices: phone, PC, and the Tabletop Simulator table. Each edit is saved locally first and sent when there's a
connection; the newest edit of a record wins.

The server is `server.py` (standard library and SQLite only), for you and a few friends, each with their own records:

```sh
python3 server.py --db rb.sqlite adduser NAME     # asks for a password; nopasswd and revoke: see --help
python3 server.py --db rb.sqlite serve --port 8080 [--proxy]
```

The page talks to `syncServer` in `web/settings.js` (https://rb-api.raumi.dev), or the one typed in the login dialog. CORS
allows `RB_ORIGINS` (default https://rb.raumi.dev), localhost and pages opened from disk.

**Passkeys**: with an OpenID provider ([Pocket ID](https://pocket-id.org)) the page offers "Continue with passkey". The server is
the client (authorization code, PKCE): `RB_OIDC_ISSUER`, `RB_OIDC_CLIENT_ID`, `RB_OIDC_CLIENT_SECRET`, `RB_PUBLIC_URL`, callback
`<RB_PUBLIC_URL>/oidc/callback`, and `RB_OIDC_INTERNAL` if the provider has a private address. The ID token's signature isn't checked
because it comes straight from the token endpoint: reach that over HTTPS or a private network only. An existing account adds its
passkey while logged in; anyone else the provider lets in gets a new account. A page opened from disk has only the password.

**Fonts for a group**: files named `<family>-<weight>[i].otf` (`Arpona-700.otf`, `i` for italic; also `.ttf`, `.woff2`) in `RB_FONTS`
(default: `fonts` beside the database) go to accounts whose passkey login says they are in the provider's group `RB_FONT_GROUP`
(default: `fonts`), at `GET /fonts`. Groups are read at each passkey login, so a change counts from the next one; `revoke` ends it at once.

**OpenRift**: each account can keep an [OpenRift](https://openrift.app) API key here (`/openrift/…`), sealed with
`RB_SECRET` (32 characters or more; without it there are no OpenRift routes). The server mirrors the collection's copies by
OpenRift's changes since the last read, adds and removes copies, and passes the decks through, at most 900 requests an
hour per account (OpenRift allows 1000 a key). `RB_OPENRIFT` points it at another OpenRift. A refused key is a 409, never a
401, so the page stays logged in. The key goes in on the account sheet; **Compare collections** there shows what differs from
this page's counts, adds the copies only OpenRift has, and sends the copies only this page has to OpenRift's Inbox, after
asking. Copies the other side has in another version or printing of the card are left out, so nothing counts twice.

## Tabletop Simulator

The [table](https://github.com/raumi-verse/riftbound-tts) loads your decks and saves your games. In the account dialog
press **New code** and type it into the game's chat: `rb login K7M2QX`, once per saved table (a code works once, for ten minutes;
the table gets a token for it, which the dialog lists and can revoke). Then `rb decks` to list your decks, `rb deck 2` (or a name) to
spawn one at your seat. The points counters get Conquer / Hold / Extra buttons; when someone reaches 8 the game is saved for
every seated player who logged in, with the opponent's list. It shows up on the deck's page marked "write notes".

## Rift Atlas

**▶ Rift Atlas** on a deck opens it on [Rift Atlas](https://play.riftatlas.com), the browser simulator. The Firefox extension in
[`atlas/`](atlas) brings the games back: once a game is in your history there (when you're back in the lobby, or open Game
history), it's saved in rb with its result, score, both legends and your deck, and for games played in that browser also the
points by turn and who went first. A game corrected on Rift Atlas is corrected in rb; what you wrote or changed in rb stays.
Games from before the extension are only added when you ask for it, in its window.

The deck is the one with the legend you played. With several, it's the one you opened from rb, or the one you picked for that
legend last time; otherwise the extension asks. Games against yourself or with more than two players aren't saved.

It reads what the page shows you anyway, asks Rift Atlas for nothing itself, and doesn't touch your login there. To connect it,
press **New code** in rb's account window and paste the code. Its token can only read your decks and save games.

Fedora's Firefox takes it from the system folder, without Mozilla's signature (after an update, do the same again):

```
python3 -m zipfile -c /tmp/rb-atlas@raumi.dev.xpi atlas/*
sudo cp /tmp/rb-atlas@raumi.dev.xpi '/usr/lib64/mozilla/extensions/{ec8030f7-c20a-464f-9b0e-13a3a9e97384}/'
```

Then restart Firefox. Other builds want it signed (addons.mozilla.org, "On your own"), or load it until the next restart from
`about:debugging`. If games don't arrive, **Copy report** in its window says what it saw, without names.

## Settings

`web/settings.js` (commented): the goldfish rules (`goldfish`), default query, default sort, the sort inside champion groups, grid/list, card size,
folding, hiding tokens/runes, domain order, the sync server, the points to win, scan debugging. Edit and reload.

## Files

- `sync.py`: fetch, fold printings into cards, link champions, write `web/cards.js`
- `art.py`: the scan's art index, `web/art.js` (needs Pillow and NumPy)
- `server.py`: the sync server (accounts, records, sharing, pictures of custom cards, the table's endpoints, the OpenRift key and mirror)
- `web/icons/`: the game's symbols (domains, might, exhaust, energy, types, rarities, keyword banners) from Piltover
  Archive's CDN; `sync.py` downloads missing ones
- `web/query.js`: query parser, filters, sorting, grouping (no DOM)
- `web/deck.js`: reading decks (lists, Piltover deck codes), writing deck codes, the deck building rules (no DOM)
- `web/sim.js`: the goldfish simulator (no DOM); `web/goldfish.html`, `web/goldfish.js`: its page
- `web/store.js`, `web/sync.js`: the records in the browser and their sync; `web/account.js`: the account button
- `web/collection.js`: collection counts, quick entry, pasted lists; `web/scan.js`: scanning
- `web/library.js`: decks, versions, games, records, the game being played (no DOM); `web/match.js`: the legend picker, the game sheet
- `web/rift.js`: the collection here against the one on OpenRift, and what's new there (no DOM)
- `web/custom.js`: your own cards among the page's (no DOM); `web/custom.html`, `web/custom-page.js`: making them;
  `web/face.js`: drawing them, and reading a frame's layers (its header has all their names);
  `web/plates.js`: the signs engraved in name bars; `web/export.js`: PDF, PNG and ZIP
- `web/share.js`: links to decks and the collection, and what friends send
- `web/draft.js`: a deck being built and the rules' caps (no DOM); `web/builder.js`: deck mode on the search page
- `web/cardtext.js`: symbols and rules text; `web/rulings.js`: errata, ruling notes
- `web/ui.js`: sheets, steppers, chips, toasts; `web/shell.js`: the running game's bar; `web/cardview.js`: tiles, the card dialog
- `web/collection.html`, `web/collection-page.js`: the Collection page; `web/login.html`, `web/login.js`: where a passkey login returns
- `web/decks.html`, `web/decks.js`, `web/play.html`, `web/play.js`: the Decks and Play pages
- `web/app.js`: the search page: rendering, filter bar
- `web/sw.js`, `web/manifest.webmanifest`: offline use and installing as an app
- `test/`: the page's code on the real cards, `node --test test/*.test.mjs`, and the server, `python3 -m unittest discover test`
  (both run before every deploy)
- `web/index.html`, `web/style.css` (Catppuccin Mocha)

## Legal

Riftbound card search isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, Riftbound, League of Legends and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

This is an unofficial fan project, created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games.
