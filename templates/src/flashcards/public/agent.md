# Flashcards: create small, reviewable units

This page is both a vocabulary notebook and a question/answer card collection.
People recall an answer, reveal it, and grade their recall. Agents write card
content; they do not grade on behalf of a person or claim something is learned.

## Shared records

- `decks`: `title` (required, up to 120 characters), `description` (optional,
  up to 2,000), `archived` (keeps content but excludes it from review), `created`,
  and `by`.
- `cards`: `deck` (a deck record ID), `kind` (`word` or `question`), `front`
  (required, up to 2,000), `back` (required, up to 12,000), `phonetic` (optional,
  up to 400), `example` (optional, up to 4,000), `source` (optional, up to
  2,000), `tags` (up to 20 short strings), `language` (a speech language such
  as `en-US`), `suspended`, `created`, and `by`.

Store plain text. Newlines are preserved; HTML and executable markup are not
rendered. Keep the complete serialized record below 60,000 UTF-8 bytes. Do not
put credentials, private filesystem paths or generated media in these records.

Read the existing decks and cards first. Choose an existing deck by ID, or
create a clearly named deck. Use one question per card. For vocabulary, put
the word in `front`, its meaning in `back`, IPA in `phonetic`, and an original,
useful sentence in `example`. Put a reference or explanation of uncertainty in
`source`. Do not copy proprietary dictionary entries or learning-app assets.
For an explanation, separate its key ideas into concise question/answer pairs;
verify facts and flag uncertainty instead of presenting guesses as facts.

Example (replace the page ID and use the returned deck ID):

    myco page data list --page <page-id> --collection decks
    myco page data list --page <page-id> --collection cards
    myco page data put --page <page-id> --collection decks --id vocabulary --if-version 0 --json '{"title":"Everyday vocabulary","description":"Words from our reading"}'
    myco page data put --page <page-id> --collection cards --id recall --if-version 0 --json '{"deck":"vocabulary","kind":"word","front":"recall","phonetic":"/rɪˈkɔːl/","back":"To bring something back to mind.","example":"Try to recall the main idea before looking at your notes.","language":"en-US","tags":["learning"]}'

Use record IDs containing only letters, numbers, hyphens and underscores
(1–64 characters). A put replaces the whole record: when editing, get the
complete record and pass its current version to `--if-version`. Do not write
a projected query result back as a full record. Never overwrite another
person's edits. Live page updates display newly created cards automatically.
Avoid duplicates by comparing all content fields in the selected deck.

The **Turn an explanation into cards** button sends the person's text to the
page's handling agent using the existing host send/approval flow. On an older
host without sending, the person can send the explanation and page link in
their chat. Generation is an agent task, not an external API called by this app.

## Personal progress and review

Schedules and daily goals are device-local preferences, separated by page and
account. They are never shared page records and are not available to agents.
They do not automatically sync across computers. A read-only page can still
be studied locally. A failed local save does not advance the card or claim a
review is completed. If a write cannot be confirmed, reopen the page to check
the saved state before continuing. The app retains recent daily counts, not an unlimited
activity history. In browsers without Web Locks, do not grade in multiple
windows at once. Changing an account name on an older host may require
restoring a progress backup under the new name.

The scheduler follows the [original SM-2 day intervals and ease update](https://super-memory.org/english/ol/sm2.htm),
mapping the four buttons to quality 2/3/4/5. Incorrect recall restarts the
interval sequence and gets a ten-minute relearning step; correct first and
second reviews are due after one and six days. Later intervals use the previous
ease factor, rounded up. Ease is bounded below by 1.3; defensive limits cap
extreme imported schedules. This is not FSRS or a full recreation of another
application's scheduler. Repeated attempts on the same card do not inflate
the day's new-card or review count. New-card counts mean introductions, not
proof of mastery. Daily goals cover all decks on this page and are soft goals:
people can explicitly continue beyond them.

Speech uses only installed **local** Web Speech system voices. It requires a
local voice matching the card's speech language. No speech API keys, remote
voices, recordings or external audio requests are used. Some embedded browsers
do not expose system speech; the page explains unavailability instead of
substituting a network service. Install a local voice in the device settings
and try again. Speech stops when changing cards, leaving review or opening a
dialog. Autoplay is a personal opt-in setting.

## Import and export

- UTF-8 CSV, TSV and [Anki plain-text exports](https://docs.ankiweb.net/manual/importing/text-files)
  are read locally, with a column-mapping preview. Comma, tab, semicolon and
  explicit separator headers are supported. Map word/question, meaning/answer,
  phonetic, example, tags, source and deck. Headers such as `#separator`,
  `#columns`, `#deck`, `#html` and special Anki column declarations are handled.
  HTML becomes plain text; scripts and media are not executed. Bad rows must
  be corrected or explicitly skipped. Duplicate content is skipped, not
  overwritten. Imports may stop partway after a failed write; the report shows
  progress, and retrying skips already imported content.
- This version does not import `.apkg` packages, media, cloze templates or Anki
  scheduling history. The person must confirm column mapping for custom note
  types. It does not provide a copyrighted vocabulary database or word images.
- JSON is the complete card-content backup format, with an optional copy of
  personal progress. Keep files containing progress private. Restoring progress
  is opt-in, matches card content and preserves newer existing ratings.
- CSV is for content exchange and excludes schedules. Spreadsheet-formula
  prefixes are escaped with an apostrophe; use JSON for a lossless backup.
- Each file is limited to 1,000 cards and 2 MiB. Export a smaller deck when
  necessary. Neither export nor import silently deletes existing shared cards.
