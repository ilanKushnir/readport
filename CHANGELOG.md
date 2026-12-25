# Changelog

Notable changes, newest first. Versions follow [semver](https://semver.org);
while ReadPort is pre-1.0 a minor bump may still change a contract, and
anything that does is called out under **Upgrading**.

## 0.41.1 - 2026-12-25

Publishes 0.41.0, which has no image of its own: one of its tests failed on
Node 26, and nothing is published until every check passes.

## 0.41.0 - 2026-12-25

A release of repairs. Scanning, playback, offline copies and accounts were
gone through end to end, along with every page of the interface.

### Your library

- **An unreachable folder no longer empties the library.** When a library
  folder is empty or cannot be read, which is what an unmounted share looks
  like, its books stay as they were instead of being marked missing.
- **Pairs outlive a new copy of the same book.** Retagging an audiobook,
  embedding a cover in Calibre or copying a file without its date used to throw
  away the pair and its alignment. They now go only when the text, or the
  length of the recordings, turns out to have changed.
- **A moved book is followed** between library folders, and when another file
  takes its old place.
- **More EPUBs open as they should:** text in an older encoding such as
  windows-1255, file names in Hebrew or with a stray `%`, contents entries
  with formatting inside, and titles that look like a number.
- A cover search that got no answer says so, and is no longer remembered as a
  book without a cover.

### Reading and listening

- **A lost connection no longer ends the player.** Press play and the book
  goes on from where it stopped, or from where you moved it meanwhile. Reading
  along does the same.
- **The "end of chapter" sleep timer** stops at the end of the chapter in
  audiobooks with a file for each chapter too.
- **Opening the player no longer overwrites** the speed and skip lengths
  chosen on another device.
- A chapter or a page that fails to load offers to try again, and the place
  you had reached is not written over meanwhile.
- A book replaced on the server is downloaded afresh; its old chapters are
  never left beside new ones.

### Interface

- Small controls have a full-size touch area on a phone, buttons respond to a
  press, and hover effects no longer stick after a tap.
- The wide layouts of the library, settings, statistics and pairing pages were
  straightened out, in both directions of writing.
- The reader and the player are landmarks for a screen reader, dimmed text is
  readable, and Escape closes only the dialog in front.
- Statistics start the week on the day your region does, and the streak in the
  library agrees with the one on the statistics page.
- English and Hebrew wording was edited throughout. Background jobs in Settings
  are named in every language.

### Security

- Changing your password signs out every other session, also when you came in
  through a sign-in proxy, and guessing the current one is limited to 10 tries
  in 5 minutes.
- An admin who is demoted, disabled or deleted takes along the invitations they
  had open.
- Signing out while the server cannot be reached says so instead of showing the
  sign-in page over a session that is still open.
- A session is renewed only by calls to the API, so a share page kept by a
  cache in between never carries somebody's cookie.
- A cover offered from a book's other format is not shown to somebody that
  format is hidden from.
- A crafted EPUB can no longer hold up the server through its contents page or
  a malformed tag.

### Running it

- A restart no longer counts against the jobs it interrupts, and Retry gives a
  failed job all its attempts back.
- A full disk during the alignment model's download fails that job. It used to
  stop the server.
- One stored setting this version does not accept no longer resets the others,
  library folders included.
- Matching a large library's ebooks and audiobooks no longer blocks the server.

## 0.40.2 - 2026-11-25

### Fixed

- **Highlighting works on an iPhone.** In Safari, and in Chrome or any other
  browser on an iPhone, the menu over selected words came up but a tap on
  Highlight, a colour, Note, Bookmark or Share did nothing, online or off. The
  menu keeps the selection by cancelling the press that lands on it, and
  WebKit then sends no click at all; its buttons now act as the finger lifts.

## 0.40.1 - 2026-11-25

### Fixed

- **A tap on Highlight always highlights.** On a phone whose storage had
  stopped answering - which happens after the app has been in the background
  for a while - choosing a colour did nothing: no highlight, no message, and
  nothing sent. The mark now shows as it is made, whatever the storage is
  doing, and is kept another way (and still sent) when the usual one does not
  answer within two seconds. The same goes for notes, bookmarks, recolouring
  and removing.
- **A highlight made offline in a downloaded book stays on the page.** On a
  connection that comes and goes, the highlight reached the server but the
  book's offline copy of its marks was not renewed, so the next time the book
  opened without a connection the highlight was missing until it was opened
  online again. The offline copy is now updated on the device the moment the
  server takes the change.

## 0.40.0 - 2026-10-22

### Added

- **Rescan from the library.** Admins get a refresh button next to Edit on
  the library view: it queues the same scan as Settings -> Libraries -> Rescan
  libraries now, spins while the scan runs, and new titles appear as they are
  indexed - no need to wait for the periodic rescan
  (`RP_SCAN_INTERVAL_MINUTES`, hourly by default) after adding a book to
  Calibre.

## 0.39.1 - 2026-10-15

Republishes 0.39.0, whose image was not published: the release check found
`RP_AGENT_URL` missing from `.env.example`.

### Fixed

- `.env.example` documents `RP_AGENT_URL`.

## 0.39.0 - 2026-10-15

### Added

- **Connect an agent with one message.** Settings -> Agent access -> Connect
  an agent makes a message to paste into an assistant's chat (Hermes, Claude
  Code, anything that can make an HTTP request). It carries a one-time connect
  code instead of an API key, so no working credential is left in the chat:
  the agent trades the code for a read-only key of its own at
  `POST /api/agent/v1/connect`, stores it, and installs the ReadPort skill.
  Settings shows the agent connecting as it happens; an unused code can be
  cancelled, and dies after 24 hours either way. A bare key by hand is still
  there for scripts.
- **An installable ReadPort skill** at `/api/agent/v1/skill.md`: setup, every
  route, the shapes of books, positions and marks, paging, limits and errors,
  written for this server. `GET /api/agent/v1/me` now names the server's
  version, so an agent knows when to fetch it again.
- **`RP_AGENT_URL`** (optional): a direct address returned to connecting
  agents as `baseUrl`, for agents that run next to ReadPort and would
  otherwise go through a CDN whose bot filter refuses plain HTTP clients.

## 0.38.0 - 2026-10-05

### Changed

- **Highlights, notes and bookmarks work without a connection.** Made,
  recoloured, edited or removed offline, a mark changes on the page at once
  and is kept on the device until the server can be reached - when the
  connection comes back, or the next time the app is opened, even after the
  browser was closed. A mark that arrives late keeps the time it was made,
  and one sent twice is still one mark.

### Fixed

- **A click that lets a selection go does only that.** With words selected,
  clicking other words moved the voice to them while reading along (and
  otherwise opened a mark or toggled the controls); now it only clears the
  selection, and the next click moves the voice.
- **Removing a highlight on a poor connection works at the first tap,**
  instead of seeming to do nothing until one of several tries got through.

## 0.37.1 - 2026-10-04

### Fixed

- **Space held down plays or pauses once.** Held a moment too long, Space
  repeated, and played and paused by turns - a slow press could end where
  it began. The arrows still repeat when held, winding on.

## 0.37.0 - 2026-10-04

### Changed

- **Keys that fit each way of reading, on a computer.** Reading along,
  Space plays and pauses the voice instead of turning the page, the arrows
  move it a sentence on or back, and Shift with an arrow moves it fifteen
  seconds; Page Up and Down still turn the page on their own, to look
  ahead. Reading on its own, the arrows, Space and Page Down turn pages,
  and in scroll view they now carry on into the next chapter at the end of
  one. In the player the arrows move fifteen seconds either way, and a
  chapter with Shift.

### Fixed

- **Space no longer presses the button you last clicked.** Space after
  clicking play toggled twice and did nothing, and after clicking Read
  along it switched reading along off; a control reached with Tab still
  takes Space. No key acts while you type in a field or with ⌘, Ctrl or ⌥
  held - ⌘← went Back and seeked the audio at once.

## 0.36.1 - 2026-10-03

### Fixed

- **Some ebooks came out blank, and could not be synced.** A book whose
  chapters open with an empty title written the XML way (`<title/>`), as
  some editors and DRM-removal tools write it, had every chapter read as one
  long title: the pages were empty, and a sync failed at once with "no
  alignable text". Those chapters now read in full, and a book that came out
  blank is read again by itself after the update - its sync can then run.
  A book that genuinely has no text (pages that are pictures) now says so
  when you try to sync it.

## 0.36.0 - 2026-10-01

### Added

- **Invitations in the language of the person you invite.** An invitation,
  and the approval of someone who asked to join, can name a language: the
  sign-up page opens in it, the message you send them is written in it,
  and their account keeps it. Approving a request offers the language they
  asked in first.
- **Set someone's app language yourself.** When you add a person, and for
  anyone already on the server under Manage, choose the language ReadPort
  speaks to them; they can still change it in Settings.
- **Sign in with an email address.** An account can carry an email - the
  one a join request was approved for, or one an admin gives it - and the
  sign-in page takes it in place of the username.

### Fixed

- **Approving a join request now gets the person in.** The invitation it
  made only reached them if they reopened their share link in the same
  browser, and the admin had nothing to send. Approving now hands you the
  link and the code, with an Email button that writes the message for you,
  and "Send the link" stays on the request until they sign up; their share
  page, if they left it open, turns into the account form by itself.

## 0.35.0 - 2026-10-01

### Added

- **Read along from the beginning while a book is still syncing.** A sync
  now works through the book from the start forward and read along
  follows whatever it has done, so a book paired a moment ago is ready to
  read along with from the beginning about half a minute after its sync
  starts - the sync runs some twenty times faster than the narration, so
  someone starting at the beginning never catches up with it. Until it
  has, the bar says so ("Getting read along ready", or "Syncing this part"
  with roughly how long it will be) and the page waits instead of walking
  on. Switching to the player at the same sentence still waits for the
  finished sync, and a book that is already synced keeps its sync while it
  is synced again.

### Changed

- **A sync picks up where it stopped.** What a sync has heard is kept as
  it goes, so one interrupted by a restart or an update carries on from
  there instead of starting again from the first second of the narration.

## 0.34.0 - 2026-10-01

### Changed

- **Syncing follows the voice much more closely.** A sync listens to a
  short sample of the narration every minute instead of every two and a
  half, and times everything in between from those. Measured against what
  the narration actually says at points no sample heard, on seven hours
  of a real audiobook: half the sentences within 0.5-0.6 seconds of the
  voice (was 1.2), 83-93% within two seconds (was 72-75%), the worst 5.8
  seconds (was 11.5). It takes longer: about fifteen minutes for a
  six-hour audiobook. Books already synced keep their sync; press Sync
  again to get the new one.

### Fixed

- **Text the narrator skips is no longer spread over the narration.** A
  preface between the spoken title and chapter one, or a chapter's
  summary page, was timed as if it were read: the highlight swept through
  the preface while the voice read chapter one, and the chapter's first
  sentences came late. A stretch whose text could not have been read in
  its time now has the skipped part taken out (the whole chapter files
  between the two nearest matches, or the opening of the one the
  narration resumes in), and what is left is timed at the narrator's own
  pace. The narration's own announcement in its place shows as "Only in
  the audiobook".

## 0.33.1 - 2026-09-30

### Fixed

- **The server no longer stops answering while it scans.** A library scan
  read the start and end of every book file one after another, holding
  the whole server still while it waited. On a library on a network share
  whose files were not already cached - after a restart, or while a sync
  read gigabytes of narration - that was minutes in which nothing
  answered: not the app, not its health check, so it was restarted as
  dead, scanned again, and a sync under way started over each time. The
  scan now reads without blocking, several files at a time, and does not
  read again a file whose size and date have not changed.

## 0.33.0 - 2026-09-30

### Added

- **Only in the audiobook.** An audiobook sometimes has what its ebook does
  not: an introduction, a passage one edition kept and the other cut, the
  music after a part. Reading along used to go quiet there - the highlight
  let go, the page stopped, and a stretch between two chapters said nothing
  at all. Now a card above the transport says the voice is reading a part
  the ebook does not have, counts down to where the text picks up, and
  offers Skip to the text; the page waits at the sentence the voice comes
  back to, marked, and Back to the voice goes there. A stretch counts only
  when, once the untimed text inside it is read at the book's own pace,
  half a minute of narration or more is left over, so text the aligner
  could not place and a reworded sentence never set it off.

### Changed

- **Friends in the other format.** A friend listening to the audiobook of
  the book you are reading (or reading while you listen) is placed at the
  sentence the narration is on, through the sync, instead of at the same
  fraction of the other format, and the chapter is named as your book
  names it. A second narration of the same ebook counts as the same book.
  The friends bar also asks the server once where it asked twice.

## 0.32.2 - 2026-09-30

### Fixed

- **The screen stays on while reading along.** With the voice turning the
  pages and nobody touching the screen, a phone locked itself after its
  usual minute or two, mid-chapter. The screen now stays on while
  read-along plays, and sleeps as usual once it is paused or stopped.

## 0.32.1 - 2026-09-30

### Fixed

- **The library, where you left it.** Opening a book from the middle of
  the library and coming back - by the back gesture, the back button or
  the Library tab - started the library again at the top, its search and
  order forgotten. Each shelf, grouping and language now comes back as it
  was left while the app is open: the same search, format and order, the
  same books drawn at once, and the book that was opened exactly where its
  card was. The Library tab tapped on the library still goes to the top.
- **The plus on a cover.** On a phone the plus that adds a book to a shelf
  sat on the book's title under the cover. It is on the cover's bottom
  corner again, with the saved-here dot beside it.
- **No zooming.** Two fingers or a double tap no longer zoom the whole app
  on a phone, and focusing the search in the Languages sheet no longer
  zooms the page in.

## 0.32.0 - 2026-09-29

### Added

- **Highlights and notes as a real PDF.** Export as PDF no longer goes
  through the browser's print dialog: the server sets the pages in type
  (Typst, with its fonts bundled in the image). A title page with the
  cover, the title and what the export holds over a faint harbour; a
  contents page for a long export by chapter; each highlight in the
  reading face with its colour down its edge, its note beneath and the
  place and date under it; and a closing line. Night is dark to the edge
  of every page on every device, the iPhone included, where printing
  could only put dark pages on white paper. The export page shows the
  first pages themselves before anything is saved, and Save PDF hands
  over the file: the share sheet on a phone, a download elsewhere. Hebrew
  and Arabic are set right to left, Chinese, Japanese and Korean in faces
  of their own, and a long title steps down rather than crowding the
  cover. For the API: `POST /api/books/:id/notes/export`.
- **Chapter names.** An export can open each chapter that has marks with
  its name, and leaves the chapters without any out. The names follow the
  book, so choosing them puts the marks in book order, and choosing
  another order leaves them out; the options say so when either happens.
  The sort that was called Position is now called Book order.

### Upgrading

- The image is about 70 MB larger: the typesetter, and the fonts the PDF
  is set in (Latin, Greek, Cyrillic, Hebrew, Arabic, Chinese, Japanese,
  Korean and emoji).

## 0.31.2 - 2026-09-29

### Fixed

- **Where you left off, at a sentence.** The marker at the reader's place
  was a bar and a dotted rule at the exact character the place is kept
  to, which is as often inside a word as between two. It now starts where
  reading picks up - the beginning of the sentence, or of the word when
  that sentence began on the page before - as a soft glow from the first
  word that is gone by the end of about a line, with a short ember in the
  margin beside the line. Scrolling, the sentence's first line is the one
  brought up under the bar. The place itself is unchanged, and still kept
  to the character.

## 0.31.1 - 2026-09-29

### Fixed

- **A tapped sentence, and only that one.** Reading along, a tap on a
  sentence started the voice up to a second before it - an allowance for
  timings the aligner was unsure of - so it played the end of the sentence
  before, and lit that sentence beside the one tapped. The voice now starts
  at the very beginning of the sentence tapped, and that sentence alone is
  marked from the moment of the tap, even while the seek is still landing.
  The same goes for turning the page with the voice and for switching read
  along on.

## 0.31.0 - 2026-09-29

### Added

- **Reading places.** A book keeps the reader's place apart from where
  they only looked. Opening a passage - a quotation someone sent, a
  highlight or a note, a search result, the contents, the slider, a
  footnote - is a look: nothing is recorded while the reader looks, so the
  book still opens at their place, their percentage in the library and
  what friends see stay where they were, and a "Back to your place" chip,
  with a notch on the progress bar, takes them back. Reading on there for
  a while (a couple of pages, over half a minute) makes it where they are.
  The reader's contents have a Places tab: the reader's own place, the one
  read most, with its chapter, the sentence it stopped at, how long they
  read and when; and the other places they read on at for a while, each
  kept until they go back to their own place and read on there for a
  quarter of an hour, or forgotten by hand. Reading on through where
  another place stopped joins the two. Everyone already reading a book
  starts with their place where the book is open now. For the API:
  `GET /api/books/:id/places` and `DELETE /api/books/:id/places/:placeId`.
- **Quotes that open at the passage.** A shared quotation's link names its
  passage: someone who can read the book lands on those words, as a look
  that leaves their own place where it is.

### Changed

- **The way back after a jump stays.** The chip that offered it vanished
  after a page of reading at the new spot; it now lasts until the reader
  goes back, reads on there for real, or closes it, and the way back to
  one's own place, once closed, stays closed until that place moves.

## 0.30.0 - 2026-09-29

### Added

- **A preview in Reading settings.** The settings open on a few lines of
  the book at the reader's own place, copied from the page with its own
  markup, and show every change as it is made: the type, its size, weight
  and spacing, the margins, the theme and brightness, and the voice's mark,
  drawn where and how the page draws it. It stays at the top while the
  settings scroll beneath it, so on a phone, where the sheet covers the
  page, the page is still in view.
- **How strong the highlight is.** With the sentence being read
  highlighted rather than marked in the margin, a Strength slider under
  the choice sets how strongly, from a faint tint to a clear band; the
  default is a little stronger than before.

### Fixed

- **The voice's mark stays chosen.** Choosing the highlight over the margin
  mark did not last: each time the settings were read back, the margin mark
  was filed under every device, where it outranked the reader's choice.
  Settings stored that way read back as chosen now. A change also travels as
  that one setting: a reader left open on another device used to send back
  its whole, older copy of the settings the next time anything was changed
  there, over whatever had been chosen since. It catches up with the other
  devices when it comes back to the screen, and a change it could not send
  is sent the next time the app opens. For the API:
  `PATCH /api/prefs/reader`.
- **Selecting text stopped working.** Tapping outside a note with something
  written in it asked whether to discard it only after the note had slid
  away; Cancel left it open but out of sight, and the reader's selection
  menu and frame waited on it until the app was restarted. The question
  comes first now, and Cancel keeps the note on the screen. A translation
  shown beside the page that disappeared from under it did the same.
- **Turning the phone kept the text larger.** On an iPhone, turning to
  landscape enlarged the text, and in an app on the home screen it did not
  always shrink back on turning upright. The text stays the size it was
  set to.

## 0.29.0 - 2026-09-26

### Added

- **Edit many books at once.** An Edit button beside the library's heading
  turns the grid into a choice: a tap on a cover selects the book instead
  of opening it, and a bar at the foot of the screen changes every book
  selected. Curators set their language (or give it back to each book's own
  file and text), from the same searchable list of languages the library
  filters by; a title owned in both formats changes as one book. Everyone
  can put the books on a shelf or the reading list, and take them off the
  shelf being looked at, with an Undo; admins hide them or show them again.
  The selection holds across a search, so books found by two searches can
  be changed together. For the API: `POST /api/books/language`,
  `POST /api/books/hidden`, `POST /api/shelves/:id/remove` and
  `POST /api/reading-list/add`.

### Changed

- **Dialogs on a computer.** Wider than a phone, what the book page's tools
  open (Metadata, Pair, Languages, Add to, Save offline, Download files,
  Hide) was a card pinned to the bottom corner, and a long one became a
  tall, narrow strip down the right edge of the screen. They are dialogs in
  the middle of it now, each as wide as what it holds; the searchable ones
  hang from near the top, so the list moves under a search field that
  stays put. The same goes for the app's other windows, except the
  reader's and the player's own panels, which keep to the corner so the
  page or the player stays in view. A phone keeps its sheets as they were.

## 0.28.0 - 2026-09-25

### Added

- **Pair a book from its own page.** Curators and admins have a Pair tool
  beside Languages on the book page. It shows the edition the book is paired
  with (to open, or to unpair), a match the library scan suggested (to take,
  or to mark not a match), and every book of the other format, found by
  title or author and ranked by the pair scan's own score, so the right one
  is usually at the top. A pick becomes the book's one other edition: what
  either book was paired with before is let go, after asking when that takes
  a book from its pair, and timing the two together is queued. The notice
  about a suggested match on a book's page opens it too. For the API:
  `GET /api/books/:id/pairing`, and `replace` on `POST /api/pairs/link`.
- **Pairing on a phone.** Pairing and Stats sit at the top of the Shelves
  sheet instead of at its very bottom, and Pairing shows how many
  suggestions are waiting for review.

## 0.27.0 - 2026-09-24

### Added

- **A book's metadata, for admins.** A Metadata tool on the book page opens
  what ReadPort knows about the book: its file - or an audiobook's folder,
  with each of its files - by name, where it sits in the library, the whole
  path as the server sees it with a Copy button, its format, size and last
  change on disk, and a warning when it is gone; what the book says about
  itself - title, author, series, language, publisher, identifiers, genre,
  narrator, year; and ReadPort's own record - its id, when it was added and
  last indexed, its state, where its language and cover came from, its
  length, its pair and whether it is hidden.

## 0.26.7 - 2026-09-24

### Fixed

- **Audiobooks named after their folders when their files disagree.** A
  multi-file audiobook took its title from its first file's own title tag,
  which names that file's chapter: a shelf of books called "01 - …01", with
  no author. A tag now names the book only when most of its files agree on
  it, and otherwise its folders do, laid out as Audiobookshelf lays them -
  `Author/Book` or `Author/Series/Book`, with the series and its volume
  number ("Book 2", "Vol. IV", Roman numerals too) read from the folders.
  Audiobooks already in the library are named again by the first scan after
  the upgrade, and stay playable while they are.
- **Russian tags from old taggers read as Russian.** Text written in a
  Windows Cyrillic code page arrived as Latin letters ("Ðèâêà"); it is read
  as Cyrillic.
- **Moving a book keeps it.** A book moved or renamed between two scans came
  back as a new book - its progress, marks and shelves left with the old one,
  now missing. It is recognised by its contents and kept.

## 0.26.6 - 2026-09-24

### Fixed

- **The shelves open with their background on an iPhone.** The sheet rose
  without its colour, which appeared only once it had stopped. It now
  rises whole from behind the tab bar, and a rule above the bar keeps the
  two apart while the shelves are open.

## 0.26.5 - 2026-09-24

### Fixed

- **"Last seen" is when someone last used ReadPort.** People showed the
  last password login, which is "never" for anyone who joined by
  invitation and weeks out of date for anyone whose session simply lasted.
  It now follows use: any signed-in visit, through the sign-in proxy too,
  and it stays after signing out. Migration 26 fills it in from what the
  server already knew.

### Changed

- **The shelves stand on the tab bar on a phone.** The shelves sheet
  reaches nearly to the top of the screen and leaves the tab bar in reach,
  in the sheet's colour, so tapping Shelves again closes it. Another tab
  goes there and takes the shelves away.

## 0.26.4 - 2026-09-24

### Fixed

- **The library's top stays put.** Choosing Ebooks or Audiobooks, a
  language or a search took Continue, the week's strip and the library's
  totals away with it, and everything under them - the control just
  pressed included - jumped up the screen. Only the books below change
  now; what you are in the middle of stays where it was.

## 0.26.3 - 2026-09-24

### Fixed

- **Every page turns, wherever your finger lands.** In page view, taps and
  swipes on empty paper - below a chapter's last line, around a picture -
  did nothing from a chapter's second page on: no turn, no controls. A book
  whose front matter is full-page pictures could leave a reader on a page
  they could not turn either way. They are read on the page itself now,
  and a sideways swipe is always the reader's, never taken by the browser
  as a pan.
- **No blank page after a picture.** The flower after a chapter's last line
  is left out when it would stand on a page by itself, so a cover or a
  full-page illustration is followed by the next chapter, not by a dark,
  empty page.
- **A stalled connection no longer holds the next chapter.** The app's
  session check, which book requests wait on, gives up after five seconds.

## 0.26.2 - 2026-09-24

### Fixed

- **A tab takes you to the top.** Tapping Library (or any tab) on the page
  it opens scrolls that page smoothly back to its top, as a phone's tab bar
  does, and arriving from elsewhere starts at the top: the library, its
  shelves and its groupings share one page, and the scroll used to carry
  over from whichever of them was open before.

## 0.26.1 - 2026-09-24

### Fixed

- `.env.example` lists `RP_GOOGLE_BOOKS_KEY`. 0.26.0 was tagged but never
  published - the release check that every variable the server reads is
  documented stopped it - so this is the first build of everything in
  0.26.0 below.

## 0.26.0 - 2026-09-24

### Added

- **Covers for books without one.** On the page of a book with no cover, a
  curator is offered one: the cover of the same book's other format straight
  away, and what the catalogues have for its ISBN, title and author when they
  press _Find a cover_. The suggestion stands in the cover's own frame,
  marked as one, with _Use this cover_, a way through the others, and _No
  thanks_. A picked cover is kept in ReadPort's data volume, goes to the
  book's other format too when that has none, and can be changed or removed;
  the library's files are never touched.
- **An admin chooses where covers come from.** Settings → Libraries → Book
  covers lists Apple Books (sharp store covers in many languages), Audible
  (audiobooks only), Google Books (by ISBN, and by title too with
  `RP_GOOGLE_BOOKS_KEY`) and Open Library, each on or off; with none ticked,
  no lookup ever leaves the server. _Suggest covers automatically_ (off by
  default) looks a coverless book up as soon as a curator opens it.
- **About sections laid out.** A book's description is shown as its
  formatting - paragraphs, emphasis, lists, headings, links - rather than as
  the HTML or Markdown it was written in, with entities decoded. Nothing in
  it can run; links open outside ReadPort. A long one folds under _More_.
- **Languages to search.** The library's language button opens a panel
  like the reader's search: the languages the shelf holds, each with its
  flag, its own name and its number of books, found by typing a name in any
  of them - "рус", "Russian" or "ru". The format control beside it has its
  icons back, its labels centred, and drops the icons only where a label
  would not otherwise fit.
- **Sheets you can pull down.** On a phone every bottom sheet rises out of
  the bottom edge and goes back the same way, and its handle - the whole
  strip above the title, and the title row - drags it: let go far enough
  down, or flick it, and it closes; anything less settles back. Choosing a
  shelf slides the Shelves sheet away as the shelf opens.
- **The Shelves tab looks like what it does.** It opens a menu over the page
  you are on rather than going somewhere, so it is drawn as a control: its
  icon on a tile, a rule between it and the tabs that are places.
- **An ebook's own folder cover.** An EPUB with no cover inside it takes the
  `cover.jpg` beside it when the folder is that book's alone, as Calibre lays
  a library out.

### Upgrading

- Nothing to do. A migration adds the columns and table the cover picker
  keeps its work in. Cover lookups reach the network only when a curator asks
  or an admin turns automatic suggestions on; see docs/security.md for what
  is sent and to where.

## 0.25.0 - 2026-09-23

### Added

- **The same book in other languages.** A curator can link a book to its
  editions in other languages - a novel and its Russian translation - from
  a new Languages tool on the book page, where ReadPort also suggests the
  likely ones: the same author whatever alphabet the name is written in, the
  same place in a series, the length a translation into that language would
  have, and the same chapters. The pairing page lists every such guess in
  the library, to link in one sitting. A book's formats come along: an ebook
  and the audiobook it is paired with are one title. Linked, a book's page
  says _Also in Russian_, with how far you are in each.
- **Matched paragraph by paragraph.** Two editions' texts are matched in the
  background with Gale and Church's length-based alignment, with chapter
  starts and numbers as anchors. It reads no words - no dictionary, no model
  - so any two languages ReadPort indexes can be matched, and an abridged or
    rearranged translation is reported as matched loosely rather than passed
    off as close.
- **Carry on in the other language.** The reader and the player have a
  languages button: _Read from here_ and _Listen from here_ open the other
  edition at the matching paragraph - through a pair's narration alignment
  when an audiobook is at either end - and say so when they arrive. Select a
  passage, or ask from the button, to see it as the other language has it,
  with the paragraph it matches marked on the page and a way to carry on
  from there.
- **Friends across languages.** A friend reading the translation is on your
  book's page (_in Russian_) and on your progress bar, at their place carried
  into your edition, with the chapter named as your edition names it.
  Recommending a book that is in several languages offers the edition in the
  language the friend reads.
- **The sample library** has an invented Russian translation of the Lantern
  of Ash Harbor, paragraph for paragraph, to link and try all of this with.

### Fixed

- **A new book is a new page.** Going from one book's page, reader or player
  straight to another book's - following a link on the page itself - kept
  what was open on the first: a sheet, a way back to one of its chapters.
  Each book now gets a fresh page.

### Upgrading

- Migration 24 adds the tables for linked editions, dismissed guesses and
  paragraph matches. Nothing to configure.

## 0.24.0 - 2026-09-23

### Added

- **A new version says so.** An app kept on a home screen can go on
  running the version it was opened with for weeks. ReadPort now asks the
  server which version it runs - when the app opens, when it comes back to
  the front, and every quarter of an hour while it stays there - and when
  the server's is newer, a card at the bottom of the screen says a new
  version is ready, with Refresh at its foot. Refresh reloads into the new
  version, and What's new follows when it has something to say. Not now
  puts the card away until the app is next opened. It is never shown over
  a book being read or listened to. This is the first version that can
  show the card, so it first appears for the release after this one.

### Fixed

- **Removing a highlight clears it at once on an iPad.** After Remove, the
  highlight stayed on the page until something else, like selecting text,
  repainted its line. Safari repaints text when a highlight is added to or
  taken out of the set it belongs to, but not when the whole set is
  swapped for a new one, which is how highlights were redrawn; they are
  now changed in place. Recolouring a highlight, the mark a search leaves
  and the line lit up after a handoff or a new bookmark had the same
  delay, and are fixed with it.

## 0.23.0 - 2026-09-23

### Added

- **Turn the page with the voice.** Reading along in page view, a tap on
  the text moves the voice, so the page could only be swiped - which
  turned it without the voice. A slim tab now sits against each edge of
  the screen, in the margin beside the text: it turns the page and the
  voice starts reading the new one, into the next chapter at the end of
  one. When the page begins in the middle of a sentence and little of it
  is behind, the voice starts at that sentence so it is heard whole, and
  the page waits for the voice instead of flipping back to it; when most
  of it is behind, the voice starts at the first sentence on the page. In
  a right-to-left book the next page is the left tab.

### Changed

- **On this device shows a book owned twice once.** A book saved in both
  formats was two cards on the shelf. It is one, and its badge marks which
  editions are on the device. The shelf's count in the sidebar counts
  titles and updates as downloads finish or are removed.
- **Invented books everywhere in the repository.** Tests, docs, comments
  and the QA scripts used published books, their authors and quotations
  from them as examples; every example is now an invented title by an
  invented author, with prose written for the purpose. The sample
  library's Lantern ebook changed by one sentence, so an existing
  development library suggests its pairing again.

## 0.22.1 - 2026-09-23

### Fixed

- **The read-along card lines up with the bar.** On an iPad, upright or on
  its side, the card that opens over the bar was narrower than the bar and
  held to its end, so it looked shifted off it. It is now exactly as wide
  as the bar, edge over edge, still pointing at the Read along button.

## 0.22.0 - 2026-09-23

### Added

- **Hidden books.** An admin can hide a book from everyone but the admins:
  Hide, on the book page, asks first and says what it does. A hidden book
  leaves everyone else's library, search, shelves, reading lists, notes,
  stats and friends' activity, its share links stop opening, and every
  address that names it answers as if it did not exist - to curators and to
  API keys too, an admin's included. Nothing is deleted: readers' progress,
  notes and shelves are all there again when it is shown again. The ebook
  and the audiobook of a title owned twice are hidden together. For admins
  a hidden book's cover fades back and wears an eye struck through, its page
  says who hid it and when, with Show to everyone beside it, and a Hidden
  shelf lists them.
- **The whole audiobook as one ZIP.** Download files, on a book owned in
  both formats or an audiobook in many files, offers each edition once: the
  ebook's file, and every audio file in one ZIP, in play order, in a folder
  named for the book. The ZIP is streamed as it is built, with its exact
  size known up front so the browser can show the progress. The files one
  at a time are still there beneath.

### Changed

- **Scroll with the voice moves a passage at a time.** The page used to
  drift up continuously at the narrator's pace; now it holds still while an
  aligned passage is read and glides once when the voice reaches the next.
- **Save offline shows its progress anywhere.** A pill above the tab bar,
  in the corner on a desk, shows what is being saved and how far it has got
  wherever you are in the app; the book page and the device shelf follow it
  live, and the bar counts bytes rather than files.

### Fixed

- **Saving a big audiobook offline no longer fails part way.** A gigabyte is
  some 120 requests, and the first one to fail used to end the download.
  Every request is now tried again, up to six times, once the connection is
  back and the app is in front; a response that goes quiet is abandoned and
  asked for again; the screen stays on while it runs. A download the app
  was closed during is reported as stopped, rather than frozen at its last
  percent, and carries on the next time the app opens.
- **An audiobook is prepared for offline once.** The server used to read and
  hash the whole audiobook inside the request for its offline manifest, and
  again on every retry, long enough for a phone or a tunnel to give up. It
  now does that once, in the background, saying how far along it is, and
  keeps the result.
- A copy saved offline of a book that has since left the library, or been
  hidden, is removed from the device when it is next opened.
- The week's figures on the home page keep their words together on a
  phone.
- **On an iPad on its side, the bar and the read-along card stay together.**
  With two pages on screen the progress bar sat under the left-hand page
  and the read-along card under the right, pointing at nothing. They are
  one centred unit now, the card over its own button, in a right-to-left
  interface too.

### Upgrading

- Two migrations: `books.hidden_at`/`hidden_by` (22) and `track_hashes`
  (23). Both are additive.

## 0.21.1 - 2026-09-23

### Added

- **Your account at the top of Settings.** Your initial, and your name
  where there is room, at the end of the page's title, opening a short
  menu: who is signed in, the account settings, and Sign out. Signing out
  was a button near the foot of a long page.

### Changed

- **Save offline and Download file.** The book page's two download buttons
  said "Download" and "Save a copy", which read as the same thing twice.
  Save offline keeps the book inside ReadPort to open without a connection,
  under the cloud the On this device shelf wears, with a tick in it once
  saved. Download file hands the book's own file to the device. Save
  offline has no border now, like the other tools in its row, and on a
  phone the row's icons line up.
- **Read, Read along, Listen** stay those three words once a book is
  started. "Continue reading", "Read along from here" and "Listen from
  here" made the buttons long, and the progress bar above them already
  says where they continue from.
- **The pairing note** under a paired book shows only when switching will
  not do what the buttons promise: the pair is not timed yet, or the other
  edition is not on this device. It was on every paired book.
- **A book's language shows by itself.** Where it came from, such as "read
  from the text", is the chip's tooltip.

### Fixed

- **Auto-scroll draws no margin mark.** The page moves under a fixed line
  for the voice, and the mark in the margin said nothing the moving page
  did not.

## 0.21.0 - 2026-09-23

### Added

- **Prints.** Small linocut vignettes of a harbour town that keeps books:
  an empty bookcase on a pier for an empty library, a boat of books while
  the first scan runs, a bare shelf, a stack tied with string for the
  reading list, a ship's log for notes, two deck chairs for friends, a sea
  chest for this device's downloads, and a telescope for a search that
  finds nothing. The harbour itself runs along the foot of the sign-in
  page, and a printer's flower closes every chapter. Each is printed in the
  theme's own ink, so it is terracotta on paper and a lighter terracotta on
  the dark ground.
- **Clothbound covers.** A book with no cover of its own is bound in one of
  six bookcloths (waves, gulls, lighthouses, anchors, shells, stars) with
  its title and author on a paper label, instead of a plain block of
  colour.

### Changed

- **One language at a time.** The row of language chips is one button
  beside Ebooks and Audiobooks, "All languages" until a language is
  chosen. It opens a card of the library's languages with their counts;
  choosing one closes it, and the button shows the language in the accent.
  On a phone it sits at the end of the format control's row, as the globe
  or the chosen language's flag.

### Fixed

- **"All" is as wide as its neighbours** in the library's format control on
  a phone. A rule meant for four labels on the Notes page trimmed every
  segmented control to four pixels of padding, and "All" shrank to its
  three letters.

## 0.20.0 - 2026-09-23

### Added

- **Read along from the book page.** A paired book's page now offers all
  three ways to take it - Read, Read along, Listen - as three buttons in
  the same order whichever edition you are on, with Read along between the
  other two because it is both. It opens the ebook at the resolved
  position with the voice already on the page (`?along=1`), and is
  disabled with a reason until the pair is aligned. This also puts two
  secondaries on the phone's second line, where before one sat alone at
  half width.

### Changed

- **The read-along icon is a narrator.** A head and shoulders with the
  voice coming off them, mirrored in RTL so the voice faces the text; the
  text-lines-with-bars it replaces read as an equaliser.
- **The scroll-with-the-voice icon** is text with a doubled chevron
  running down beside it, for "keeps going by itself", in place of a plain
  down arrow.

## 0.19.2 - 2026-09-23

### Changed

- **The read-along transport grows out of its button.** The controls are
  a card above the bar with a beak pointing at the Read along button,
  which wears a halo in the card's tint while the voice is on the page,
  so the two read as one thing. Listen steps aside while it is.

## 0.19.1 - 2026-09-23

### Fixed

- **Page mode on an iPhone, at last.** WebKit lays out a single column
  declared by count alone as no columns at all: one tall column running
  off the page, which every check then rightly called trapped, so page
  mode fell back to scrolling on every phone. The page box now declares
  the width of its column as well as the count, which is what WebKit
  needs to form the columns, and the overflow columns that are the pages.
- **A figure taller than the page** is scaled to the page in page mode
  instead of trapping the rest of the chapter below it.
- **The voice's mark in a chapter that scrolls.** In the scrolling
  fallback the mark was dropped whenever the page was to be driven for
  the voice, and came back only once a scroll had detached the following.
  The fallback now uses its own scrolling box everywhere the scroll mode
  uses its own: the mark, the driven page, and a tap at the page's edge,
  which moves a screen rather than a chapter.

## 0.19.0 - 2026-09-22

### Fixed

- **Pages that blinked.** A chapter the page layout could not hold - one
  with a figure taller than the page, say - was let scroll, then judged
  again from the scrolling layout, where nothing is trapped, and put back
  into columns, where it was, and so on at the speed of a render: the text
  and the footer flickering between the two while the tab ground to a halt.
  The judgement is made only while the chapter is in columns, and a chapter
  that scrolls stays scrolling until it is opened again.
- **The resumed line, let go by the voice.** The mark where you last
  stopped fades as the sentence being spoken leaves it, the way it fades
  when you scroll past it. It used to stay: a bar in the margin at the
  resumed line while the voice was a page away, which read as the voice's
  own mark gone astray - and, with the sentence highlighted instead of
  marked, as a marker that would not go.
- **The search pill keeps to the end of the top bar** on a phone, where
  the chapter title between the buttons and the pill is gone.
- **A row under a finger no longer lights up** while the contents list is
  scrolled: hover is for pointers that can hover.

### Changed

- **The selection's menu** is a pill, each icon with its name under it, and
  the small cross that dropped a selection is gone: Escape, or a tap
  elsewhere, does that. A tapped highlight's row is captioned the same way.
- **Search opens as a launcher does:** one field near the top of the page,
  the matches filling in as you type, Enter opening the first. No sheet,
  no Search button.
- **Following the voice, drawn.** The two ways of showing the voice - a
  mark in the margin beside the line, or the sentence highlighted - are
  chosen from two small drawings of a page rather than two phrases.
- **The contents sheet's tabs** stay in its head while the chapters or the
  bookmarks scroll under them.

## 0.18.0 - 2026-09-22

### Fixed

- **Pages on a phone.** The pages view scrolled whole chapters on an
  iPhone: the fallback to scrolling fired whenever the chapter's
  `scrollHeight` ran past its box, and WebKit reports a multi-column box's
  `scrollHeight` as if it were one column, so every chapter longer than a
  page "failed" and never recovered. Trapped text is judged by geometry
  now, on every pass, so a chapter is paged again once its fonts have
  settled.
- **Marks that keep up with the text.** The resumed line, the margin
  mark, the spoken sentence, the blink and the selection frame were
  positioned in the viewport and moved by script on scroll, a frame or
  two behind the text on a phone. They live inside the scrolling box now
  and move with it natively. The margin mark is held to the sentence being
  spoken, so it no longer drifts a line or two above the wash.
- **A selection that ends where the text does.** Only the text is
  selectable, so a drag to the foot of the page no longer runs into the
  chrome and lights the screen blue.
- **The library no longer pans sideways on a phone.**

### Changed

- **The reader's bars.** Above: back, contents (chapters and bookmarks in
  one sheet, opened on the chapter being read, which is now unmistakable),
  type, and search drawn as the small field it opens. Below: a people
  button for the friends in the book, the bar with their beads, the
  percentage, and round buttons for Read along and Listen. The page's own
  bookmark moved to the top of the bookmarks tab.
- **The selection.** One outline around the whole selection instead of a box
  per line; a toolbar of four icons, highlight, note, bookmark and share,
  with the colours behind the highlighter; a tapped highlight offers its
  colour, a note, sharing and removal the same way; the docked strip is
  gone. On a phone the platform's own edit menu is taken down once a
  selection settles, and a tap on the selected words brings it back while
  ours steps aside, so one menu shows at a time. A shared passage goes out
  whole, on its own lines, with the link on a line of its own.
- **Following the voice** is a setting: a mark in the margin (the default)
  or a wash on the sentence, one at a time.

## 0.17.0 - 2026-09-22

### Added

- **Friends who are here right now.** A friend whose position in a book
  moved within the last few minutes (six for a reader, a minute and a half
  for a listener, the cadences their devices report at) is in it now: their
  bead on your progress bar breathes, the card names them Reading now or
  Listening now, and so do the book page's friends line and the Friends
  page, which all ask again once a minute while they are in front of you.
  Presence is the same shared position, no more: a friend who does not
  share progress shows nothing new.
- **The foot of Settings** shows the version this is and a link to the
  project on GitHub. Tapping the version reopens What's new, seen or not.

### Changed

- **Share is one button.** It opens a small menu: copy the link, send it
  on WhatsApp, hand it to the phone's share tray, and, once a link exists,
  withdraw it. Opening the menu makes no link; the first thing that needs
  one does. The book page's actions are two rows now: the ways to open the
  book, then a quieter row of tools (Add to, offline, Share, Save a copy),
  which on a phone is four icons with short labels under them.
- The API answers `GET /api/books/:id/share` with the caller's live link
  for a book, or nulls, without making one; friends and their progress
  carry a `live` flag.

## 0.16.0 - 2026-09-22

### Added

- **A link to a book.** Share on the book page makes a link that previews
  in WhatsApp, Telegram or iMessage with a picture composed from the cover,
  the title and "Shared with you on ReadPort"; the plain app address keeps a
  card of its own. Someone with an account sees who shared the book and can
  put it on their reading list, where it says "Recommended by" in the
  friend's colour (a recommendation accepted from the Friends inbox says the
  same). Someone without one can sign in on the spot or ask to join with an
  email address; admins see the requests at the top of People, with a dot on
  Settings, and approving one lets the same link, with the same address,
  create the account and open the book. Nobody is let in without an admin
  saying so; the routes under `/s/` are the one public page about a book,
  rate limited and bounded to that book's title, author and cover.
- **Share a passage.** The selection menu in the reader has a Share button:
  "Look what I read in {title}", the quotation and the book's link, through
  the phone's share tray or to the clipboard.
- **A selection can run past the page.** Turn the page with a selection
  held and a Continue selection pill waits at the top of the next one;
  tapping it makes the reader's next tap the end of the selection, across
  as many pages as it takes. The selection is framed line by line in the
  theme's accent, with a small cross to drop it.
- **Holding the thread.** A step back of a page or two inside a sitting is
  a re-read, and the diary counts them (further back is navigation and is
  not). The stats page reads them as steadiness: how often you went back
  this week against your usual, the hours of the day by how well the
  thread held, drawn under the heatmap in its own cells, and the steadiest
  run of hours once there is evidence for it. The best-time recommendation
  weighs it lightly, under minutes and pace.
- **Every book's language is read from its text.** Twelve windows spread
  through the book, classified by script first and by character trigrams
  after, with an answer only when they agree by a clear margin; for an ebook
  that reading outranks the file's tag (so often a tool's default) and
  yields only to a curator's override. The library toolbar gains a row of
  language chips with flags and counts, kept in the address, and the
  sidebar's Languages group shows the same flags.

### Changed

- **Friends on the progress bar are beads.** A friend is a bead in their
  colour with their initial, on the reader's bar, its full slider and the
  player's scrubber alike; two friends too close step aside by a bead. The
  way to the card is a stack of the same beads beside the percentage, "+n"
  past three, and any bead opens it too.
- **Read-along sits on the line.** The spoken mark is drawn on the exact
  line boxes of the words in every theme, size and mode; auto-scroll eases
  in and out instead of jumping; and tapping an earlier passage to move the
  narration back shows where the voice picks up, a gradient over the
  sentence that is full at its first word and gone by its last, pulsing
  gently twice. A sentence the page ends in the middle of now turns the
  page the moment the voice crosses onto the next one, judged by where the
  voice is within the sentence rather than where the sentence starts; on a
  two-page spread it used to read the rest from a page you could not see.
- **The other-device offer stays.** "Another device is at 69%, jump
  there" left after eight seconds; it is an offer, not a report, so it now
  waits until it is taken or closed with its cross, and leaves with the
  book.

### Fixed

- **The compact progress bar** was caught by the footer's chapter-label
  rule, which clipped its position dot (and now the friends' beads) to the
  line's three pixels and let the line shrink to nothing beside the
  read-along pill on a phone. It keeps a minimum width, and a friend's bead
  that steps aside from a neighbour no longer lands on the next one.

### Upgrading

- Two migrations: one adds the share and join-request tables and the
  reading list's provenance; the other adds two counters to the reading
  diary and clears the sittings of the last 29 days, which the first start
  derives again from the progress history. After the upgrade a job reads
  every ebook's language again from the chapter text already on disk, a
  hundred books at a time, behind every scan.
- The container carries two fonts under `server/fonts` for the preview
  picture. Nothing in the configuration changes; set `publicUrl` in Settings
  if share links should carry an address other than the one the sharer's
  browser used.

## 0.15.2 - 2026-09-22

### Fixed

- **A page left open no longer counts as reading.** A sitting's time is now
  the sum of its steps, each counted only up to what it can plausibly hold:
  an ebook records a checkpoint when the position moves and nothing while
  one page stays on screen, so a page is five minutes at most, and a device
  left open on a page and picked up again inside the ten-minute gap counts
  five minutes rather than nine. Audio reports every fifteen seconds while
  it plays and nothing while paused, so a pause counts twenty seconds at
  most. Sittings from before this rule keep their wall-clock time; the
  recent ones, whose every heartbeat the progress history still holds, are
  derived again with the new rule on first start. Narration left playing is
  listening as far as the app can tell; the sleep timer is the tool for
  that.

### Upgrading

- One migration adds a column to the reading diary and clears the sittings
  of the last 29 days, which the first start derives again from the progress
  history. Nothing else changes.

## 0.15.1 - 2026-09-22

### Fixed

- **The search on the Pairing page's Unpaired tab looked unfinished:** a bare
  field with the icon beside it. It is now the library's own search box.

## 0.15.0 - 2026-09-22

### Added

- **Export options for highlights.** Export as PDF opens a sheet first:
  Paper or Night, an A4, Letter or Phone page (the phone page is narrow and
  reads at full width on a phone screen), what to include (highlights,
  notes, bookmarks, the cover, chapter headings, position and date lines,
  notes under highlights), the order, and the text size. Choices are
  remembered on the device and can be changed from the preview. The
  document itself is redesigned: the ReadPort mark and wordmark on a title
  page with the cover, the counts and a colour legend; running chapter
  heads; colour bars printed as borders so printers keep them; and a Night
  look with light type on dark pages that survives Save as PDF.

### Changed

- **The Pairing page is four tabs.** Suggested holds the matches waiting
  for a yes or no, Linked every pair with where its alignment stands,
  Unpaired the books with no other edition, Dismissed the noes in case of
  a change of mind. Each pair is one compact row - the two covers, the
  title, its state in a chip (aligned, aligning, queued, ready to align,
  model needed, failed) and, once aligned, the coverage strip at a glance -
  with only the one action that state calls for. Evidence, the narration
  language, the full alignment report and unlinking open under the row.
  The alignment work panel names what it counts: the rows marked Ready to
  align sit directly beneath it, with a checkbox each, and the two
  alignment options fold away behind one line. The processing panel folds
  to one line when nothing is running.
- **A synced pair wears the switch arrows between its two formats** on the
  library tile, in ember, instead of a third pill saying SYNC. The badge
  already said the title was owned twice; the join now says whether the
  two editions meet.
- **The shelves drawer leads to everything.** All books at the top of the
  shelves, and on a phone a More group with Stats and Pairing, which the
  five-tab bar has no room for.

## 0.14.2 - 2026-09-22

### Fixed

- **A book opened and closed again appeared under On the go** with 0:00 in
  and an empty bar. A book is on the go once you have spent a minute with it
  or covered any ground.

## 0.14.1 - 2026-09-22

### Changed

- **The three actions on a Reading Now row carry icons** - the open book or
  the play triangle to resume, the headphones or the book for the other
  edition, a turn of the arrow for the reset - and the reset stands apart at
  the end of the row in soft ink, so it no longer reads as loudly as the two
  ways into the book.

## 0.14.0 - 2026-09-22

### Added

- **"What's new."** A reader who was here before a release is told, once, on
  the way in: the version, a short list of what changed, and older releases
  one tap away with a divider per version. Three ways to close it. The seen
  version lives on the account, so dismissing it on a phone dismisses it on
  the laptop, and a brand-new account is never handed a changelog for
  software it has not opened. Never over a book.
- **Your reading.** A stats page at `/stats`, and a one-line strip on the
  library home. Every sitting is recorded as it happens - one book, one
  device, one stretch of time - and kept for good, unlike the progress
  history it is derived from, which is compacted after a month. The page
  says when you read (a week-by-hour map), how much, in which format, how
  long a typical sitting runs, how far through each open book you are and
  roughly how long is left at your own pace on it, and, after two weeks of
  evidence, the one suggestion the page allows itself: the hour of the day
  you read best, judged on how long your sittings run there and how fast
  you move, relative to your own average - never to anyone else's. Hours
  are worked out in the browser's own timezone, streaks need five minutes
  to count a day, and one long Sunday is not allowed to become advice.
- **Connected apps.** Settings → Connected apps takes the addresses of the
  apps beside this library - Calibre-Web Automated, Audiobookshelf,
  Shelfmark, ReadMeABook, Kavita, or anything else - and shows them as
  tiles at the foot of the shelves for everyone on the server. A "smart
  integration" switch sits beside each, disabled and labelled as coming:
  reading those apps through their own APIs is not built yet, and the
  settings page says so rather than implying it.
- **Friends.** Everyone on a server already shares one library; a
  friendship is consent to see each other's place in it. Ask, accept or
  decline from a Friends page; each friend wears a colour you choose. Open
  a book a friend has open and a small button sits by the progress bar:
  it names where they are - chapter, percent, how long ago, how far ahead
  or behind you - and a switch per friend draws them on your bar as a thin
  mark in their colour, remembered per book. A friend listening to the
  audiobook edition of a linked pair counts as being in the ebook, and the
  other way round. Recommend a book to a friend with a one-line note; it
  waits on their Friends page and as a dot on the tab until they look.
  Sharing can be switched off, and then friends are told nothing at all.
  Nothing written in the margins is ever shared.
- **Highlights and notes, by book.** The Notes page opens on the books
  that carry marks, with counts and the colours used; a book's own page
  lists every highlight, note and bookmark under its chapter, sortable by
  place, date or colour, filtered by kind and colour, each one a tap from
  its place in the book. Export as PDF prints a clean document: a title
  page with the cover and the counts, then the marks under running chapter
  heads, colour bars that survive printing, passages in the reading face,
  and right-to-left passages set the right way round.

### Changed

- **Release notes are the one exception to full translation.** They are
  written in English when a release is cut; a language that has not caught
  up shows the English line rather than holding the release. The dialog's
  own chrome is translated everywhere.

### Fixed

- **A title owned in both formats appeared twice on Reading Now, Finished
  and the Continue band.** Collapsed to one row, which stands for the
  edition touched most recently - a row that resumed at page one of an
  untouched ebook while the reader was half way through the narration was
  the complaint. The row names the other edition's position and offers it;
  a title finished in one format and under way in the other appears once on
  each shelf and never twice on either; the sidebar counts rows, not
  editions; reset stays per edition and the button now names which.
- **Manual linking offered books that were already linked** - and the two
  pickers did not even agree, since paired audiobooks were hidden behind
  their ebooks while paired ebooks were offered. `filter=unpaired` now does
  it in SQL. An unreviewed candidate still counts as unlinked: that is
  exactly what somebody opens the sheet to correct.
- **Turning an iPad lost the page.** The reader now re-lays itself out on
  any change of viewport - orientation, a split view, a keyboard - and
  lands back on the sentence it was showing, in one column or two; auto
  layout decides one or two pages again after every turn. Every page turn
  recorded the page after the one on screen when turns were instant (which
  reduced motion forces), so each later relayout moved the reader forward:
  fixed, and the place is re-checked on return from another app too.
- **Jumping to a highlight in a two-page spread landed a page early.** The
  jump measured against a page count that a rotation had made stale; it
  now measures the live layout and verifies the passage is on screen.
- **The contents panel opened on whichever tab was last used** and gave no
  hint of the current chapter. It opens on Chapters, with the current one
  marked; the audiobook's chapter list is marked the same way.
- **The Look Up and Translate menu on an iPhone stopped appearing after a
  few highlights.** A transition that never ended left the selection
  toolbar re-measuring itself on every frame, which is what stops iOS from
  drawing its own callout. The loop is gone, and the pointer kind that
  decides how much room to leave for that callout is read per selection
  rather than remembered from the last mouse click.

### Upgrading

- Two migrations run on first start: the reading diary and the friends
  tables. The diary is then derived once from the progress history the
  library already holds, so the stats page does not begin on upgrade day;
  on a large library that first start takes a few seconds longer. Nothing
  else changes: no new configuration, no change to the API already in use.

## 0.13.0 - 2026-09-16

### Added

- **The interface in 23 languages.** English, Hebrew, Russian, Arabic,
  Spanish, French, German, Portuguese, Italian, Dutch, Polish, Ukrainian,
  Czech, Romanian, Swedish, Danish, Norwegian Bokmål, Finnish, Greek, Turkish,
  Japanese, Korean and Simplified Chinese, chosen per account in Settings and
  followed to every device; the browser's language is the default, English the
  last resort. Hebrew and Arabic turn the shell right-to-left while every book
  keeps its own direction. Plurals, numbers, dates, relative times and
  language names follow the interface language. Translations other than
  English are model-generated and say so. See docs/localization.md.
- **A book's language, with where it came from.** A curator's override that
  survives every rescan, the file's own tag, the other _verified_ edition of
  the same book, or the prose itself - and "unknown" is browsable too. Filter
  by several languages at once from the sidebar. A French audiobook paired
  with an English ebook is now under French, because language narrows
  editions before a pair collapses to one card.
- **Facet counts describe the view in front of you** - a search, a format, a
  progress shelf, the downloads on this device - rather than the whole
  library, and Browse survives being offline.
- `GET /api/pairs/:id/chapters`: where each chapter sits in the narration,
  which is what lets "Back to the voice" open the right chapter in one move.

### Changed

- **Pointing Compose at your library is a `.env` edit, not a file edit.**
  `RP_EBOOK_PATH`, `RP_AUDIOBOOK_PATH`, `RP_ALIGNMENT_PATH` and
  `RP_HTTP_PORT` are read by `docker-compose.yml`, which no longer has to be
  touched at all - so `git pull` stops conflicting with your mounts. The
  defaults are the sample library and port 8383, exactly what the file
  hard-coded before, so an existing install behaves identically.
- **Compose passes through the variables `.env.example` always claimed it
  did.** `RP_SESSION_DAYS`, `RP_LOG_LEVEL`, `RP_CLIENT_IP_HEADER` and
  `RP_CLIENT_IP_SOURCES` were documented but silently dropped by the stock
  file; setting them in `.env` now does what it says. CI fails if that drifts
  again, and if any `RP_*` the server reads is missing from `.env.example` or
  the reference table.

### Fixed

- **The dedicated worker did not get the alignment settings.** With
  `--profile worker`, `RP_DEFAULT_LANGUAGE` and `RP_SCAN_INTERVAL_MINUTES`
  reached the web container and not the container that actually aligns and
  scans, so a library whose language of last resort was not English aligned as
  though it were. The worker now receives them, plus `RP_LOG_LEVEL` and the
  session secret it was otherwise generating a second copy of into `/data`.
- **Reading progress could be filed under the wrong person.** Signing out
  while a player was open, or leaving a tab on the login screen while someone
  else signed in from another tab, could deliver one account's checkpoints
  under another's. Every checkpoint now carries the account it was captured
  for, the server refuses to file it under anybody else, a page delivers
  nothing until it has confirmed who is signed in, and sign-out seals the
  queue.
- **A reader lost an hour of page turns after a phone glanced at the book.**
  A visible reader whose heartbeats are being recorded but not applied now
  re-states its position once and holds the claim again.
- **Without IndexedDB a book would not open.** Progress lives in memory for
  the page instead, and the reader is told.
- **Opening the app with no network recorded nothing at all.** Because no
  server could confirm who was signed in, every checkpoint was dropped -
  emptying durable progress in exactly the case it exists for. Reading
  offline now records for the account this device already had signed in;
  each event still carries that account, and the server still refuses to
  file it under anyone else.
- **Read-along in scroll mode yanked the page back to the start of the
  chapter** about a second and a half in, with no glide to hide it under
  reduced motion. A re-landing timer was re-armed when the top bar was
  measured, long after the narration had moved the page.
- **A reset made on another device stopped your progress silently.** It is
  announced, with a way to keep reading from where you are.
- **A device with a slow clock lost every move it made offline.** Batches
  carry the client's clock and the server corrects for the skew.
- **"Back to the voice" was dead while paused in another chapter, and while
  playing it attached to the wrong chapter first.** It opens the chapter the
  voice is in. A rewind into the untimed stretch between two chapters could
  strand the page behind the voice with no way back; it cannot.
- **The read-along marker pointed a hand's width below the spoken line after
  every relocation** (two anchors, one line), vanished on pause, and slid
  through the text when the voice changed column. Scroll anchoring, a pinch,
  or a wheel in paginated mode no longer detach the page; the first swipe
  under auto-scroll is honoured; auto-scroll is remembered and comes back with
  the voice; and the page follows again by itself when the voice reaches the
  page you went to.
- **A chapter that would not paginate was dead to progress, resume and
  bookmarks.** It is tracked, landed and bookmarked like a scrolling chapter.
- **A resumed or bookmarked line landed under the top bar on a phone with a
  notch.** Landings sit under the measured chrome. Bookmarks whose words moved
  are found by their excerpt; a bookmark jump marks the line; opening a mark
  from the Notes page offers the way back; bookmark rows are real buttons.
- **The selection toolbar sat under Apple's edit menu** when a selection
  began near the top of the screen or was a short word. It keeps clear of the
  menu's real width and position, drops a stale span, clips to the page box,
  and keeps the selection under a touch.
- **"Hide shelves" could not be undone on an iPad.** The header offers "Show
  shelves" and docks the rail back.
- **Dragging a reading-list row led the finger by a full row**, autoscroll
  needed a moving finger, Escape did nothing during a drag and closed the
  shelves dialog during a keyboard grab, and a mouse drag on a shelf grip swept
  a text selection. All fixed; overlays follow the visual viewport when the
  keyboard is up; an iPad mini held upright gets the tablet shell.
- **Reading Now:** the home page's Continue band hid a paired audiobook in
  progress behind its untouched ebook, "All in progress · N" showed the
  band's length rather than the count, offline it said "nothing here yet",
  and it opened alphabetically. One predicate now serves the count, the shelf
  and the band, narrowed in SQL.
- **A saved alignment was recomputed anyway on a fresh container**, because
  the import was queued behind the alignment it should have prevented. The
  scan imports before it queues anything, an aligned pair is not aligned
  again unless asked, a pair linked by hand comes back pair and all, a
  duration two milliseconds across a rounding boundary still matches, an
  alignment folder reached through a symlink is read (it silently imported
  nothing, and on macOS every temp folder is one), and one damaged file
  cannot stop the rest.
- **Agent API:** refusals are metered by address, `Retry-After` is measured,
  unknown key prefixes are hashed too, query strings stay out of the request
  log, and a next offset past the ceiling is not offered.
- **On a wide desktop the scrollbar was drawn down the middle of the page.**
  The scrolling element was also the element capped at the reading measure,
  so its scrollbar landed wherever that column ended, with page either side
  of it. The pane now fills the space it is given and the column is centred
  inside it, which puts the scrollbar back against the window edge. A page
  that wants a narrower measure sets `--rp-measure` instead of its own
  `max-width`.

### Security

- **`npm ci` verified nothing.** 279 of 318 entries in `package-lock.json`
  carried neither an integrity hash nor a resolved URL, so neither a local
  build nor the release image could detect a tampered tarball - while
  `docs/security.md` claimed the dependencies were pinned. Every entry now
  carries its SHA-512 hash. No version changed: the hashes were fetched for
  the exact versions already pinned.
- **Authenticated API responses carried no `Cache-Control`.** Behind a CDN
  or caching proxy configured to cache aggressively - which is ordinary in
  this audience - one account's `/api/auth/me` or `/api/annotations` could be
  served to the next visitor. `/api/` now defaults to `private, no-store`;
  content routes keep their own longer private caching, and offline
  downloads are unaffected.
- **CI ran dependency install scripts next to a write-capable token.** The
  workflow declared no top-level `permissions`, so `checks` and `docker`
  inherited the repository default. They are now `contents: read`; `publish`
  keeps its own minimal `packages: write`.
- `.dockerignore` excluded `.env` only at the root, so a stray
  `server/.env` could be copied into a build stage.
- `docs/security.md` has been corrected where it had drifted from the code:
  the real EPUB zip limits, the `.rpalign` decompression cap that does exist,
  which settings endpoints answer a non-admin, and the fact that trusting a
  proxy with `RP_TRUST_PROXY=1` hands the rate-limit guarantee to that proxy.

## 0.12.0 - 2026-09-14

### Added

- **Read-along continuity on iPad.** The active-line marker follows the
  current text column on a two-column spread, in both directions; manual
  scrolling detaches the page from the voice while the audio keeps playing,
  and _Back to the voice_ finds the nearest honest cue, gaps included.
- **Durable, exact reading progress.** Character-level locators saved to
  IndexedDB before the network, last-gasp capture on page hide, server reset
  generations that old offline queues cannot undo, and a resume marker on the
  exact line.
- **Reading Now** as a compact list of what is genuinely in progress, with a
  per-edition reset that leaves the book, its files, notes, bookmarks and
  other people's progress alone.
- **A read-only agent API** under `/api/agent/v1`, with a closed route
  catalog, per-owner rate limiting and audit logging.
- **The selection toolbar stays out of the native selection menu's way**, and
  the tablet shell scrolls its rail and its library independently.

## 0.11.1 - 2026-09-13

### Fixed

- **Behind a tunnel, every client counted as one address**, which turned the
  sign-in limits inside out: instead of protecting the owner they became a
  lever against them, since ten wrong passwords against a guessed username
  could keep the real owner locked out indefinitely, from anywhere, for as
  long as the attacker cared to keep going. `X-Forwarded-For` is only walked
  back through the hops named in `RP_TRUST_PROXY`, and a tunnel daemon sits
  one hop further out than the proxy - so the walk stopped there and the
  whole internet shared a bucket.
- `RP_CLIENT_IP_HEADER` (with `RP_CLIENT_IP_SOURCES`) names the header that
  carries the real address - `cf-connecting-ip` behind Cloudflare. It is read
  only when the TCP peer is on the list, checked on the socket rather than on
  anything forwarded, and it is used **only** as a rate-limit key: never an
  identity, never an authorization input, and it does not feed
  `RP_TRUST_PROXY`. Misconfigured, it falls back to the socket address and
  logs; it can never let anybody in.
- **The warning for this fired only in the obvious case.** It checked whether
  proxy trust was unset at all, so the subtler configuration - naming the
  proxy but not the tunnel in front of it, which looks correct - stayed
  silent. It now notices what it is actually counting, and says so when that
  is a private address.

## 0.11.0 - 2026-09-13

### Changed

- **First run no longer asks for a token.** You start the server, open it, and
  create your admin account. The token it used to demand was generated at boot
  and printed to the log, so getting past your own welcome screen meant going
  and finding it - friction for the owner, and only ever protection for the
  seconds between a container starting and its owner opening it. The window is
  still exactly "no accounts yet", and it still closes for good the moment one
  exists.
- **`RP_SETUP_TOKEN` now locks that window instead of decorating it.** Set it
  and the wizard demands it, for anyone whose instance will be reachable from
  somewhere hostile before they have finished setting it up. A token is never
  generated any more, so unset means open - and the server says so in its log
  rather than letting that be a surprise.

### Upgrading

- **If you relied on the generated token, there is nothing to do** unless your
  instance is both un-set-up and publicly reachable. On upgrade the stale
  `<data>/setup-token` file is deleted, `/api/setup/status` reports
  `setupTokenRequired` in place of `setupTokenSource`, and `setupToken` is
  optional in the `POST /api/setup` body. An instance that already has an
  admin is unaffected in every respect.
- **If your instance is exposed and not yet set up, set `RP_SETUP_TOKEN`
  before upgrading.** Otherwise the first person to reach it makes the
  account.

## 0.10.1 - 2026-09-13

### Added

- **An account signed in through an identity provider can give itself a
  password.** It never could, which meant a library fronted by Authentik had
  no way in when Authentik was down - and no way to stay reachable if that
  gate were ever removed to let invited friends in. Settings -> Account offers
  it; no old password is asked for because there is none, and once one is set
  the ordinary rule applies again.

### Documentation

- **What it actually takes to open a library that sits behind forward-auth**,
  including the part that is easy to get wrong: dropping the middleware
  without also dropping `RP_PROXY_AUTH_HEADER` leaves the username header
  forgeable by anyone.

## 0.10.0 - 2026-09-13

### Added

- **Invitation codes you can read out**: `ABCD-EFGH-JKMN` instead of 32
  characters of base64url. Case, spaces and dashes are ignored, and the
  letters that look like digits are folded onto them - so a code dictated over
  the phone still works. The sign-in page now has somewhere to type one.
- **A public address**, asked during setup and editable under Sharing.
  Invitation links are built from it, so they work for the person you send
  them to rather than only on your own network. Optional.

### Fixed

- **A rewind could strand the reader** in a chapter the voice was not in, with
  nothing to point at - the chapter walker refuses to reverse, and a rewind
  could put it in a position where the only way back counted as a reversal.
- **"Back to the voice" did nothing in a gap**, which is exactly when it is
  pressed.
- **Auto-scroll lurched line to line**; it now moves at the speed the
  narration is working down the page.
- **The highlight colours were invisible.** The selection menu's button reset
  out-specified the swatch colours and painted all five transparent.
- **The selection menu needed two tries** on a phone, and could be wider than
  the screen.
- **Chapters did not open at their beginning**, and short front matter left
  the next-section button floating in the middle of a blank screen.

## 0.9.7 - 2026-09-13

### Fixed

- **Dark theme corrections never applied on the default setting.** Three rules
  fixed low-contrast text for dark, keyed on an attribute that is only set
  when Dark is chosen explicitly - and the default is Auto, which sets none.
  Coloured text now uses the token that is correct in both themes, and a test
  keeps it that way.
- **Explanations under switches rendered as full-size body text**: `.hint` was
  styled only inside a form field.
- **A working folder looked like a broken one** in setup: the success colour
  was never defined and fell back to the primary.
- **The book page hero never stacked on a phone**, leaving the body 191px wide
  and one action button per line.
- **The offline button's downloading state had no styling**, so its label ran
  together as "Downloading12.4 MB of 210 MB"; and "Downloaded" was as loud as
  the button that opens the book.
- **Reading progress was invisible on covers in dark theme.**
- **"Yes, delete permanently" turned the friendly primary colour on hover.**

## 0.9.6 - 2026-09-13

### Added

- **Save a copy of a book.** Separate from "download for offline", which keeps
  a book inside the app: this hands over the original file. It is a capability
  an admin grants to a person - not a role - set when they are invited and
  changed later, off by default. Admins always may. Revoking it takes effect
  immediately rather than whenever a session expires.
- **Read-only API keys, for agents.** A key lets an assistant see your
  library, lists and progress and can never change anything, take the book
  files, or manage keys. The secret is shown once and only a hash is kept.
  See `docs/api.md`.

### Changed

- **The book page leads with what you can do**, not a card announcing that a
  paired edition exists. "Sync ready" is gone: it was a word this app invented,
  followed by an admission that most sentences do not switch exactly.
- **Em dashes are gone from the whole project**, and a test keeps them out.
- **Covers resolve out of the book's own colour** instead of snapping in.
- **Reading settings are ordered**, and page turns are a choice: Slide, Fade
  or Instant.

### Fixed

- **A changed file loses its pairing and its alignment.** Both describe the
  content; replace the file and they are not stale, they are wrong. A book
  that merely goes missing keeps them, so a NAS that fails to mount does not
  cost hours of computed timings.
- The library filter clipped "Audiobooks" while the control had room to spare.
- The read-along pace marker hung at a stale position while you scrolled, and
  "Back to the voice" blinked as following turned itself back on.
- Auto-scroll now holds the marker still and moves the text under it, with
  manual scrolling disabled and the toggle lit while it runs.

## 0.9.5 - 2026-09-13

### Changed

- **The reading settings are ordered.** "Layout" held the mode, the progress
  bar, and then - under the heading "Progress bar", unlabelled - the column
  count. It is now _How it reads_ (Pages or Scroll) with each mode's own
  options nested under it, and the progress bar as its own group.
- **Page turns**: Slide, Fade or Instant. Reduced-motion settings override
  the choice.

### Fixed

- Every button in the player transport rendered at 56px, making the row wider
  than the box that clips it: the skip buttons' own rule had equal
  specificity and came earlier, so it never applied.
- The reader footer's chapter label pushed the Listen pill over the
  percentage until it truncated.
- The return pill's dismiss was a `<span role="button">` nested inside a
  `<button>` - invalid, keyboard-unreachable, and a 14px target.
- The reading-list row menu opened behind the tab bar on the last rows.
- The audiobook scrubber seeked on every input event of a drag; it now moves
  the audio once, when the finger lifts.
- The read-along speed menu could not be dismissed by tapping away or Escape.
- On touch, the shelf tools covered the book count and the end of the name.
- A sheet that did not clear the notch in landscape.

## 0.9.4 - 2026-09-13

### Fixed

- **The reader could hide the end of a chapter.** Pagination was measured the
  instant the chapter was injected - before its images had any height - so a
  chapter with figures measured as a single page, paging switched off, and
  the text that arrived with the images was trapped in a box that cannot
  scroll. It is measured again once images and fonts settle; and if a chapter
  still will not divide into pages, it scrolls and says so rather than hiding
  its own text.
- **The wrong book was suggested as a match.** Sharing an author was worth a
  quarter of the pairing score - worthless as evidence when you own a dozen
  books by one writer - and a length ratio of 0.56 passed a band that ran to
  1.9 and scored full marks. Titles now carry the pair, the ratio is a curve
  centred on 1.0, and candidates compete: a book has one audiobook, so a pair
  is offered only when nothing clearly better wants either half.

### Changed

- **Read-along shows a pace marker beside the text** instead of washing every
  sentence. The wash claimed a precision the alignment cannot always keep,
  and left the page looking marked up when it drifted. The text is now lit
  only where the aligner is sure, briefly, to re-anchor the eye.
- **Auto-scroll**: a toggle that holds the marker at the middle of the screen
  and eases the page along with the narration.

## 0.9.3 - 2026-09-13

### Added

- **"Link all" on the Pairing page.** A library owned mostly in both formats
  produces dozens of suggestions, and each one was a separate tap on the very
  page whose purpose is to get them linked. Confirming in bulk makes exactly
  the same decision as confirming one at a time - alignment queued included -
  and leaves anything already settled untouched.

## 0.9.2 - 2026-09-13

### Fixed - mobile

- **The setup wizard never finished.** "Reading your shelves" waited for
  every queued job, including the alignments that are queued as soon as a
  pair is found and run for minutes each; and `/api/jobs` returns only the
  newest 100 rows, so on a library of any size the scan job fell out of the
  window and the progress bar sat on its 5% placeholder. Setup now finishes
  when the books are in, and reports progress by books indexed.
- **The setup card slid sideways** whenever a step changed: `overflow-x:
hidden` still makes a scroll container, and focusing the step heading
  scrolled the card by the width its background glow bleeds past the edge.
- **The folder picker took several taps.** Rows were 37px and the icon
  buttons 36px, under the 44px minimum, with no gap between rows.
- **Username validation never ran.** `pattern="[a-zA-Z0-9._-]+"` is invalid
  under the `v` flag browsers compile `pattern` with, so it was ignored.
- **A setup token typed on a phone was rejected** - iOS capitalised its
  first character. Usernames had the same problem.
- **Alignments could not be highlighted near either page edge**, because
  the page-turn zones sat on top of the text on touch.
- **A long URL or code block in an EPUB scrolled the whole chapter
  sideways**, or was silently cut off in paginated mode.
- **The Pairing page could be swiped two thousand pixels sideways**: the
  coverage strip drew one bar per minute of audio, unbounded.
- **A mark's popover fell off the bottom of the screen**, putting Edit and
  Remove out of reach inside a reader that cannot scroll.
- **Sheets and drawers let the page scroll behind them.**
- **The toast covered the narration transport** it was reporting on.
- Touch targets raised to 44px across chips, segmented controls, highlight
  swatches, scrubbers, speed buttons and the reorder grip.

### Changed

- **A book owned as both an ebook and an audiobook is one card**, naming
  both formats, instead of appearing twice side by side. Filtering to
  Ebooks or Audiobooks still shows that side on its own.
- **Alignment accuracy and "align every new match" are on the Pairing
  page**, next to the queue they govern, as well as in Settings.
- **Download progress is visible**: bytes rather than files on the book
  page, and a live section on the On-this-device shelf with a stop.

## 0.9.1 - 2026-09-13

### Fixed

- **Alignments could not be saved into a mounted alignment folder.** The
  entrypoint took ownership of the data, cache and model volumes but not of
  the folders named by `RP_ALIGNMENT_DIRS`, so a folder created with `mkdir`
  on the host stayed root-owned and every save failed. Setup's preflight
  reported it, but there was nothing to do about it short of a manual
  `chown`. Read-only alignment mounts are still left alone.

## 0.9.0 - 2026-09-13

The first public release. Everything before this was development under an
earlier working name and is not documented here.

### Reading and listening

- **EPUB reader**: paginated (two-page spreads on wide screens) and scroll
  modes, TOC with fragment and footnote links, in-book search, five themes,
  page dimming, seven typefaces, and full control over size, weight, leading,
  margins, justification and hyphenation. RTL is honoured when the book
  declares it and inferred from the language when it does not.
- **Audiobook player**: chapters from embedded metadata or per-file, a
  scrubber with chapter ticks, configurable skips, 0.5–3× with pitch
  preserved and remembered per book, a sleep timer, and a lock-screen Media
  Session that reports live position.
- **Read along**: the narration playing over the page you are reading. The
  spoken sentence is washed as it is read, the page turns itself to keep up,
  and tapping any line moves the voice to it. Turning a page by hand stops the
  page following; it starts again on its own once the voice reaches wherever
  you went.
- **Two-way switching** on aligned pairs, at the sentence: reader ⇄ player
  from either surface, from the book page, and from the library. Switching
  from reading to listening lands _behind_ you by however far the alignment
  admits it might be wrong, because hearing a sentence twice is a nuisance
  and hearing one you have not reached is a spoiler.

### Marks, shelves and lists

- Highlights in five colours, chosen as you make one and changed afterwards
  by tapping the highlight.
- Notes carried by a dashed underline in the text rather than being invisible,
  and a **Notes & marks** page that collects every mark across every book and
  searches note, quoted passage, title and author at once.
- A sidebar of shelves - automatic ones (Reading now, Finished, Both formats,
  Recently added, On this device) alongside shelves you make yourself - and a
  **reading list** you can order by hand.
- **Browse by what the library already says**: groups built from Calibre tags,
  audiobook genre tags, narrators, publishers, years, Calibre ratings, series,
  authors and languages, with counts, one click from the grid. A grouping the
  library cannot support is never offered, and each reader picks which ones
  they see. Nothing is written back to the files.

### Alignment

- Timing is done by **forced alignment**, not transcription: the words are
  already in the EPUB, so one CTC acoustic model (317 MB, one download, every
  language) is run over the narration and matched against the book's own
  characters.
- `standard` precision puts about 7% of the audio through the model - roughly
  six minutes for a six-hour audiobook on a 6-CPU host. `exact` decodes
  everything and takes some fifteen times as long.
- Every finished alignment is written to a mounted **alignment folder** as one
  gzipped JSON document per pair (`.rpalign`). Files are matched back to books
  by a fingerprint of the ebook's sentences and the audiobook's track lengths
  - never by path - so a from-scratch reinstall imports whatever it
    recognises after its first scan.
- The book's language is read off the book's own text, by script and then by
  function words. Nothing is downloaded to answer that.

### Offline

- Installable PWA with an offline app shell, explicit per-title downloads with
  real progress, size and removal, and a Downloaded shelf that works with no
  network at all. Downloaded pairs bring their alignment with them, so
  switching still works on a plane.
- Progress is written to IndexedDB first as idempotent events and replayed
  when the network returns; the server keeps append-only history with
  revisions, and a stale background tab can never override a deliberate
  rewind.

### Deployment

- Library folders are mounted **read-only**. The alignment folder is the only
  thing ReadPort writes to, and only through one module.
- Optional header-based SSO from Authentik, Authelia or oauth2-proxy, trusted
  only from the proxy's own address.
- A first-run wizard that tests the folders, checks ffmpeg, free space and
  permissions, creates the admin, and offers the model download; after that,
  invite links and three roles. No open sign-up.
