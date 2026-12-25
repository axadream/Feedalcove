# Accessibility

Feedalcove is a web app, so it is judged by web criteria: semantic HTML and ARIA, WCAG 2.2 level AA, touch targets of at least 44 by 44 CSS pixels, and [axe](https://github.com/dequelabs/axe-core).

This page says what works, what is limited, and what nobody has tested yet. It is not a claim of conformance.

## What works

**Reading an article**

- Opening an article moves focus to its title. The title comes first in the reading order, before the source and the date.
- Going back on a phone returns focus to the article in the list, or to the next one if it has left the list.
- Article text is read in the language of the feed, if the feed says which one it is.

**The article list**

- Each article is two stops: the article, and an "Actions" button. The article says its title, source and date, and whether it is unread, a favorite or saved for later. "Actions" opens a sheet with everything you can do with it, so no gesture is needed.
- The star, bookmark and check buttons on a row are shortcuts for mouse and touch. Screen readers and the Tab key skip them, because the sheet has the same actions.

**Moving around**

- On a phone, focus goes along between Feeds, Timeline and Reader. The system Back button goes back one screen.
- "Skip to articles" is the first stop on the page.
- After a rename, a new folder, a search or a removed feed, focus stays where you were working.

**Announcements**

- A refresh you start says when it is finished and how many articles are new. Refreshes in the background say nothing.
- An empty list and slow loading are announced.
- "Undo" messages stay for 20 seconds, and longer while the pointer or focus is on them.

**Seeing and touching**

- On touch screens every control outside the article text is at least 44 by 44 pixels.
- Text has a contrast of at least 4.5:1 in the four themes. There is a high-contrast theme and a dyslexia-friendly font.
- Text can be twice as large on a 360 pixel wide phone without buttons leaving the screen.
- Reduced motion is respected. The dot of a new article pulses for 5 seconds at most.

**Keyboard**

- Everything works without a mouse. The shortcuts are in Settings, App.
- "Single-key shortcuts" in the same place turns off the ones made of a single letter, digit or sign, such as J or /. This helps people who use speech input.

## Known limits

- The text of an article comes from its publisher. Missing image descriptions, skipped heading levels and small links inside it stay as they are.
- With an accent colour of your own, contrast depends on the colour you choose.
- The YouTube player and the pages that open in a new tab are not ours.
- A few messages in the "Add feed" dialog are only in English.
- With a mouse, controls are smaller than 44 pixels.

## How it is checked

| What | How |
| --- | --- |
| Names, roles, states | axe in Vitest for the feed list, article list, list toolbar and reader; accessibility lint rules on all components. Both run on every pull request. |
| Focus, history, announcements | Vitest |
| Sizes, contrast, large text | By hand in desktop Chromium at 360 x 740, last on 2026-12-25. axe measured contrast on the main screens and Settings; colours on gradients were calculated. |
| Right to left | By hand in Hebrew at 360 x 740 |

## Not tested yet

- TalkBack on Android
- VoiceOver on iPhone, iPad and Mac
- NVDA, JAWS and Narrator on Windows
- Voice Control and Voice Access

If you use one of these, the [test script](a11y-test-script.md) takes about ten minutes. Please [open an issue](https://github.com/axadream/Feedalcove/issues) with what you find, also when everything works.
