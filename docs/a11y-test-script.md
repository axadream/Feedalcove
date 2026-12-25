# Screen reader test on a phone

About ten minutes. You need an Android phone with TalkBack or an iPhone with VoiceOver.

**Swipe right** means one finger, to go to the next item. **Double tap** opens the item you are on.

## Before you start

1. Open https://alepax.com/Feedalcove/ in Chrome (Android) or Safari (iPhone).
2. Wait until articles appear.
3. Turn the screen reader on:
   - Android: Settings, Accessibility, TalkBack.
   - iPhone: Settings, Accessibility, VoiceOver.

The first time, a guide of three hints appears: you hear "Your feeds", what it says and "1 of 3". Its buttons are near the start of the page: "Skip" and "Next". Double tap "Skip", or go through it and note whether each hint is read once. Settings, App, "Show guide again" brings it back.

## 1. The list

| Do this | You should hear |
| --- | --- |
| Swipe right until you reach the first article | Its title, source and date, and "unread" |
| Swipe right once | "Actions for" and the same title |
| Swipe right once more | The next article |
| Go back to an "Actions" button and double tap | A sheet with Mark as read, Favorite, Read later, Share and more |
| Double tap "Favorite" | You are back on the "Actions" button. The article before it now also says "favorite". |

## 2. An article

| Do this | You should hear |
| --- | --- |
| Double tap an article | Its title, without touching anything else |
| Keep swiping right to the end | Source, date, then the whole text in order, then "Read on", "Share" and "Read later". Nothing is skipped and nothing repeats. |
| Swipe left to the buttons at the top and double tap "More article actions" | A menu with "Open original" first |
| Close the menu: Back on Android, a two-finger Z on iPhone | On iPhone, "More article actions" again. Android's Back leaves the article; that is normal. |

## 3. Back

| Do this | You should hear |
| --- | --- |
| Open an article, then double tap "Back to timeline" | The article you just closed |
| Open the same article again | Its title again |
| Android: use the system Back | The article in the list again |
| Android: use the system Back once more | It does not open the article again |

## 4. Feeds

| Do this | You should hear |
| --- | --- |
| Double tap "Feeds" at the bottom | The list that is showing now, for example "All", with its unread count |
| Double tap a feed | The name of that feed and its unread count |
| Double tap "More timeline actions" at the top, then "Refresh" | After some seconds, "Refresh finished" and how many articles are new |
| Swipe to the last button at the top of the list | "Not signed in. Sign in", or "Signed in with" and the service, then "Account" |

## 5. Large text (screen reader off)

Set the text size of the phone or browser to the largest. Look at the feeds, the list and an article. Every button should be visible and nothing should overlap.

## What to report

For each part: OK, or what you heard instead. Please add:

- the phone and its system version
- the browser, and whether you opened the app from its icon or in the browser
- the screen reader

Send it as an [issue on GitHub](https://github.com/axadream/Feedalcove/issues).
