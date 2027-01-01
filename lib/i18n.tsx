"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Lang = "en" | "km" | "vi" | "zh";

export const LANG_KEY = "stream-viewer-lang";

export const LANG_OPTIONS: ReadonlyArray<{ id: Lang; label: string; name: string }> = [
  { id: "en", label: "EN", name: "English" },
  { id: "km", label: "ខ្មែរ", name: "ភាសាខ្មែរ" },
  { id: "vi", label: "VN", name: "Tiếng Việt" },
  { id: "zh", label: "中文", name: "简体中文" },
];

const LOCALE_MAP: Record<Lang, string> = {
  en: "en-US",
  km: "km-KH",
  vi: "vi-VN",
  zh: "zh-CN",
};

export interface Dictionary {
  // Navigation & shell
  home: string;
  newTab: string;
  library: string;
  search: string;
  lock: string;
  lockLibrary: string;
  settings: string;
  appearance: string;
  searchLibrary: string;
  searchStreamsLabel: string;
  closeSettings: string;
  primaryNavLabel: string;
  mainNavLabel: string;

  // Hero
  featured: string;
  preparingLibrary: string;
  play: string;
  playNow: string;
  myList: string;
  inMyList: string;
  browseLibrary: string;
  shuffle: string;
  readyToWatch: string;
  emptyHeroTitle: string;
  emptyHeroSub: string;
  untitledStream: string;
  addedPrefix: string;
  statusPrefix: string;
  prevSlide: string;
  nextSlide: string;
  pauseSlideshow: string;
  resumeSlideshow: string;

  // Rails & catalog
  continueWatching: string;
  recentlyAdded: string;
  justAddedFallback: string;
  holdPreviewHint: string;
  searchCatalogPlaceholder: string;
  clearSearch: string;
  sort: string;
  sortDefault: string;
  sortNewest: string;
  sortTitle: string;
  allQualities: string;
  unwatchedOnly: string;
  reset: string;
  clearFilters: string;
  watched: string;
  watchedPct: string;
  resume: string;
  timeLeft: string;
  preview: string;
  stop: string;
  loadingPreview: string;
  scene: string;
  noMatchingStreams: string;
  noMatchingHint: string;
  emptyLibrary: string;
  emptyLibraryHint: string;
  loadErrorTitle: string;
  retry: string;
  ofCount: string;
  readyToStream: string;
  streamFallback: string;
  removeFromContinue: string;
  saveToMyList: string;
  removeFromMyList: string;
  playLivePreview: string;
  stopLivePreview: string;
  scrollPrev: string;
  scrollNext: string;
  loadMore: string;
  loadingMore: string;

  // Settings
  savedOnDevice: string;
  themeLabel: string;
  themeSystem: string;
  themeLight: string;
  themeDark: string;
  surfaceLabel: string;
  surfaceGlass: string;
  surfaceSolid: string;
  languageLabel: string;
  librarySection: string;
  playbackSection: string;
  keepAwake: string;
  keepAwakeHint: string;
  allowDelete: string;
  allowDeleteHint: string;
  autoVlc: string;
  autoVlcHint: string;
  scenePreview: string;
  scenePreviewHint: string;

  // Sync
  syncAll: string;
  startingSync: string;
  syncQueued: string;
  syncConfirm: string;
  syncAlreadyQueued: string;
  syncStartedHint: string;
  syncTokenRejected: string;
  syncGettingReady: string;
  syncInProgress: string;
  syncComplete: string;
  syncNeedsAttention: string;
  refreshingLibrary: string;
  refreshingSegments: string;
  dismissSync: string;
  preparingStream: string;
  checkingOpening: string;
  couldNotPrepare: string;
  cancel: string;
  videosLabel: string;
  failedLabel: string;
  preparingVideoPrefix: string;
  expiredSyncing: string;
  alreadySyncingWait: string;

  // Player & Controls
  noStreamSelected: string;
  linkExpiredRefreshing: string;
  playing: string;
  playbackFailed: string;
  openedInVlc: string;
  saved: string;
  copyLink: string;
  copied: string;
  shortcuts: string;
  diagnostics: string;
  hideDebug: string;
  deleteBtn: string;
  openInVlc: string;
  openInVlcAgain: string;
  tryAgain: string;
  nextStream: string;
  debugInfo: string;
  copiedDebug: string;
  fit: string;
  fill: string;
  loop: string;
  loopOn: string;
  loopOff: string;
  sleep: string;
  sleepOff: string;
  sleepEndOfVideo: string;
  sleepSetPrefix: string;
  sleepPaused: string;
  sleepEndedPause: string;
  sleepMinutesShort: string;
  speed2x: string;
  upNextIn: string;
  upNext: string;
  playNext: string;
  nowPlaying: string;
  queueEmpty: string;
  queueNoMatch: string;
  filterQueue: string;
  seekTimeline: string;
  rewind10: string;
  forward10: string;
  mute: string;
  unmute: string;
  volume: string;
  pip: string;
  theater: string;
  exitTheater: string;
  fullscreen: string;
  exitFullscreen: string;
  playbackSpeed: string;
  aspectRatio: string;
  pauseVideo: string;
  playVideo: string;
  shortcutPlayPause: string;
  shortcutSeek: string;
  shortcutMute: string;
  shortcutFullscreen: string;
  shortcutTheater: string;
  shortcutFit: string;
  shortcutLoop: string;
  shortcutHold2x: string;
  shortcutDoubleTap: string;
  shortcutHoldDesc: string;
  shortcutDoubleTapDesc: string;

  // Delete modal
  deletePermanent: string;
  deleteConfirmTitle: string;
  deleteConfirmBody: string;
  deleteAction: string;
  deleting: string;

  // Token gate
  privateLibrary: string;
  gateSubtitle: string;
  accessTokenLabel: string;
  accessTokenPlaceholder: string;
  showToken: string;
  hideToken: string;
  unlock: string;
  tokenRejected: string;
}

const EN: Dictionary = {
  home: "Home",
  newTab: "New",
  library: "Library",
  search: "Search",
  lock: "Lock",
  lockLibrary: "Lock library",
  settings: "Settings",
  appearance: "Appearance",
  searchLibrary: "Search library…",
  searchStreamsLabel: "Search streams",
  closeSettings: "Close settings",
  primaryNavLabel: "Primary sections",
  mainNavLabel: "Main",

  featured: "Featured",
  preparingLibrary: "Preparing library",
  play: "Play",
  playNow: "Play",
  myList: "My List",
  inMyList: "In My List",
  browseLibrary: "Browse library",
  shuffle: "Shuffle",
  readyToWatch: "Ready for instant playback.",
  emptyHeroTitle: "Your library is empty",
  emptyHeroSub: "Sync your library from Settings to get started.",
  untitledStream: "Untitled stream",
  addedPrefix: "Added",
  statusPrefix: "Status:",
  prevSlide: "Previous featured stream",
  nextSlide: "Next featured stream",
  pauseSlideshow: "Pause slideshow",
  resumeSlideshow: "Resume slideshow",

  continueWatching: "Continue watching",
  recentlyAdded: "Recently added",
  justAddedFallback: "Recently added",
  holdPreviewHint: "Press and hold a card for a live preview",
  searchCatalogPlaceholder: "Search titles, quality or ID",
  clearSearch: "Clear search",
  sort: "Sort",
  sortDefault: "Library order",
  sortNewest: "Newest first",
  sortTitle: "Title A–Z",
  allQualities: "All qualities",
  unwatchedOnly: "Unwatched only",
  reset: "Reset",
  clearFilters: "Clear filters",
  watched: "Watched",
  watchedPct: "watched",
  resume: "Resume",
  timeLeft: "left",
  preview: "Preview",
  stop: "Stop",
  loadingPreview: "Loading preview…",
  scene: "Scene",
  noMatchingStreams: "No matching streams",
  noMatchingHint: "Try clearing your search or switching quality filters.",
  emptyLibrary: "Your library is empty",
  emptyLibraryHint: "Sync your library from Settings to load available videos.",
  loadErrorTitle: "Could not load your library",
  retry: "Retry",
  ofCount: "of",
  readyToStream: "Ready to stream",
  streamFallback: "Stream",
  removeFromContinue: "Remove from Continue watching",
  saveToMyList: "Save to My List",
  removeFromMyList: "Remove from My List",
  playLivePreview: "Play live preview",
  stopLivePreview: "Stop live preview",
  scrollPrev: "Scroll previous",
  scrollNext: "Scroll next",
  loadMore: "Load more",
  loadingMore: "Loading…",

  savedOnDevice: "Saved on this device",
  themeLabel: "Appearance",
  themeSystem: "System",
  themeLight: "Light",
  themeDark: "Dark",
  surfaceLabel: "Surface",
  surfaceGlass: "Liquid Glass",
  surfaceSolid: "Solid",
  languageLabel: "Language",
  librarySection: "Library",
  playbackSection: "Playback",
  keepAwake: "Keep screen awake",
  keepAwakeHint: "Prevents your phone screen from turning off during playback.",
  allowDelete: "Allow deleting streams",
  allowDeleteHint: "Shows a delete button on cards and in the player. Always asks to confirm.",
  autoVlc: "Open in VLC automatically",
  autoVlcHint: "Hand streams straight to VLC. Useful for AV1 on older iPhones.",
  scenePreview: "Scene preview on the timeline",
  scenePreviewHint: "Builds scrub-bar thumbnails in the background on desktop.",

  syncAll: "Sync all streams",
  startingSync: "Starting sync…",
  syncQueued: "Sync queued",
  syncConfirm: "Start a sync of all streams on GitHub now? It takes a few minutes.",
  syncAlreadyQueued: "A sync is already queued or running; no duplicate was started.",
  syncStartedHint: "Sync started. Reload the list in a few minutes.",
  syncTokenRejected: "Token rejected. Lock and sign in again.",
  syncGettingReady: "Getting ready",
  syncInProgress: "Library sync",
  syncComplete: "Sync complete",
  syncNeedsAttention: "Sync needs attention",
  refreshingLibrary: "Refreshing your library",
  refreshingSegments: "Refreshing stream segments",
  dismissSync: "Dismiss sync status",
  preparingStream: "Preparing stream",
  checkingOpening: "Checking the stream and opening the player…",
  couldNotPrepare: "Could not prepare video",
  cancel: "Cancel",
  videosLabel: "videos",
  failedLabel: "failed",
  preparingVideoPrefix: "Preparing",
  expiredSyncing: "Expired segments found. Syncing this video before playback…",
  alreadySyncingWait: "A sync is already in progress. Waiting for fresh segments…",

  noStreamSelected: "No stream selected",
  linkExpiredRefreshing: "Stream link expired — refreshing and resuming…",
  playing: "Playing",
  playbackFailed: "Playback failed",
  openedInVlc: "Opened in VLC",
  saved: "Saved",
  copyLink: "Copy link",
  copied: "Copied",
  shortcuts: "Shortcuts",
  diagnostics: "Diagnostics",
  hideDebug: "Hide debug",
  deleteBtn: "Delete",
  openInVlc: "Open in VLC",
  openInVlcAgain: "Open in VLC again",
  tryAgain: "Try again",
  nextStream: "Next stream",
  debugInfo: "Debug info",
  copiedDebug: "Copied debug",
  fit: "Fit",
  fill: "Fill",
  loop: "Loop",
  loopOn: "Loop on",
  loopOff: "Loop off",
  sleep: "Sleep",
  sleepOff: "Sleep timer off",
  sleepEndOfVideo: "End",
  sleepSetPrefix: "Sleep in",
  sleepPaused: "Sleep timer paused playback",
  sleepEndedPause: "Sleep timer: stop after this video",
  sleepMinutesShort: "m",
  speed2x: "2× Speed",
  upNextIn: "Up next in",
  upNext: "Up next",
  playNext: "Play next",
  nowPlaying: "Now playing",
  queueEmpty: "No videos in the queue.",
  queueNoMatch: "No matching videos in queue.",
  filterQueue: "Filter queue…",
  seekTimeline: "Seek timeline",
  rewind10: "Rewind 10 seconds (J)",
  forward10: "Forward 10 seconds (L)",
  mute: "Mute (M)",
  unmute: "Unmute (M)",
  volume: "Volume",
  pip: "Picture in Picture",
  theater: "Theater mode (T)",
  exitTheater: "Exit theater mode (T)",
  fullscreen: "Fullscreen (F)",
  exitFullscreen: "Exit fullscreen (F)",
  playbackSpeed: "Playback speed",
  aspectRatio: "Toggle fit or fill (Z)",
  pauseVideo: "Pause (K)",
  playVideo: "Play (K)",
  shortcutPlayPause: "Play / pause",
  shortcutSeek: "Seek ±10s",
  shortcutMute: "Mute",
  shortcutFullscreen: "Fullscreen",
  shortcutTheater: "Theater",
  shortcutFit: "Fit / Fill",
  shortcutLoop: "Loop",
  shortcutHold2x: "Hold video",
  shortcutDoubleTap: "Double-tap edges",
  shortcutHoldDesc: "2× speed",
  shortcutDoubleTapDesc: "±10s",

  deletePermanent: "This can’t be undone",
  deleteConfirmTitle: "Delete this stream?",
  deleteConfirmBody: "will be permanently removed from your stream library.",
  deleteAction: "Delete stream",
  deleting: "Deleting…",

  privateLibrary: "Private library",
  gateSubtitle: "Enter your access token to continue.",
  accessTokenLabel: "Access token",
  accessTokenPlaceholder: "Paste your access token",
  showToken: "Show access token",
  hideToken: "Hide access token",
  unlock: "Unlock",
  tokenRejected: "Token rejected. Please try again.",
};

// Natural, everyday Khmer written like a native Cambodian app interface.
const KM: Dictionary = {
  home: "ទំព័រដើម",
  newTab: "ថ្មីៗ",
  library: "បណ្ណាល័យ",
  search: "ស្វែងរក",
  lock: "ចាក់សោ",
  lockLibrary: "ចាក់សោបណ្ណាល័យ",
  settings: "ការកំណត់",
  appearance: "រូបរាង",
  searchLibrary: "ស្វែងរកក្នុងបណ្ណាល័យ…",
  searchStreamsLabel: "ស្វែងរកវីដេអូ",
  closeSettings: "បិទការកំណត់",
  primaryNavLabel: "ផ្នែកសំខាន់ៗ",
  mainNavLabel: "ម៉ឺនុយមេ",

  featured: "ពិសេស",
  preparingLibrary: "កំពុងរៀបចំបណ្ណាល័យ",
  play: "ចាក់មើល",
  playNow: "ចាក់មើល",
  myList: "បញ្ជីរបស់ខ្ញុំ",
  inMyList: "ក្នុងបញ្ជី",
  browseLibrary: "មើលទាំងអស់",
  shuffle: "ប្តូរចៃដន្យ",
  readyToWatch: "រួចរាល់សម្រាប់ចាក់មើលភ្លាមៗ។",
  emptyHeroTitle: "បណ្ណាល័យរបស់អ្នកនៅទទេ",
  emptyHeroSub: "សូមធ្វើសមកាលកម្មបណ្ណាល័យពីការកំណត់ដើម្បីចាប់ផ្តើម។",
  untitledStream: "វីដេអូគ្មានចំណងជើង",
  addedPrefix: "បន្ថែមថ្ងៃ",
  statusPrefix: "ស្ថានភាព៖",
  prevSlide: "វីដេអូពិសេសមុន",
  nextSlide: "វីដេអូពិសេសបន្ទាប់",
  pauseSlideshow: "ផ្អាកការរំកិល",
  resumeSlideshow: "បន្តការរំកិល",

  continueWatching: "បន្តទស្សនា",
  recentlyAdded: "ទើបបន្ថែមថ្មី",
  justAddedFallback: "ទើបបន្ថែម",
  holdPreviewHint: "ចុចសង្កត់លើកាត ដើម្បីមើលឈុតខ្លីៗ",
  searchCatalogPlaceholder: "ស្វែងរកចំណងជើង គុណភាព ឬលេខសម្គាល់",
  clearSearch: "សម្អាតការស្វែងរក",
  sort: "តម្រៀប",
  sortDefault: "លំដាប់ដើម",
  sortNewest: "ថ្មីជាងគេ",
  sortTitle: "តាមអក្ខរក្រម",
  allQualities: "គ្រប់គុណភាព",
  unwatchedOnly: "មិនទាន់មើល",
  reset: "កំណត់ឡើងវិញ",
  clearFilters: "សម្អាតតម្រង",
  watched: "បានមើល",
  watchedPct: "បានមើល",
  resume: "បន្តពី",
  timeLeft: "នៅសល់",
  preview: "មើលខ្លី",
  stop: "បញ្ឈប់",
  loadingPreview: "កំពុងផ្ទុកឈុតខ្លី…",
  scene: "ឈុត",
  noMatchingStreams: "រកមិនឃើញវីដេអូ",
  noMatchingHint: "សាកល្បងសម្អាតពាក្យស្វែងរក ឬប្តូរតម្រងគុណភាព។",
  emptyLibrary: "បណ្ណាល័យរបស់អ្នកនៅទទេ",
  emptyLibraryHint: "សូមធ្វើសមកាលកម្មពីការកំណត់ ដើម្បីទាញយកវីដេអូ។",
  loadErrorTitle: "មិនអាចផ្ទុកបណ្ណាល័យបានទេ",
  retry: "ព្យាយាមម្តងទៀត",
  ofCount: "នៃ",
  readyToStream: "រួចរាល់សម្រាប់ចាក់មើល",
  streamFallback: "វីដេអូ",
  removeFromContinue: "ដកចេញពីបន្តទស្សនា",
  saveToMyList: "រក្សាទុកក្នុងបញ្ជី",
  removeFromMyList: "ដកចេញពីបញ្ជី",
  playLivePreview: "មើលឈុតខ្លី",
  stopLivePreview: "បញ្ឈប់ឈុតខ្លី",
  scrollPrev: "រំកិលថយក្រោយ",
  scrollNext: "រំកិលទៅមុខ",
  loadMore: "ផ្ទុកបន្ថែម",
  loadingMore: "កំពុងផ្ទុក…",

  savedOnDevice: "រក្សាទុកក្នុងឧបករណ៍នេះ",
  themeLabel: "រូបរាង",
  themeSystem: "តាមប្រព័ន្ធ",
  themeLight: "ភ្លឺ",
  themeDark: "ងងឹត",
  surfaceLabel: "រចនាបថផ្ទៃ",
  surfaceGlass: "កញ្ចក់រាវ",
  surfaceSolid: "ពណ៌ពេញ",
  languageLabel: "ភាសា",
  librarySection: "បណ្ណាល័យ",
  playbackSection: "ការចាក់វីដេអូ",
  keepAwake: "រក្សាអេក្រង់ឱ្យភ្លឺជានិច្ច",
  keepAwakeHint: "ការពារកុំឱ្យអេក្រង់ទូរស័ព្ទរលត់ពេលកំពុងមើលវីដេអូ។",
  allowDelete: "អនុញ្ញាតឱ្យលុបវីដេអូ",
  allowDeleteHint: "បង្ហាញប៊ូតុងលុបលើកាត និងក្នុងកម្មវិធីចាក់ ដោយសួរបញ្ជាក់ជាមុនជានិច្ច។",
  autoVlc: "បើកក្នុង VLC ដោយស្វ័យប្រវត្តិ",
  autoVlcHint: "បញ្ជូនវីដេអូទៅ VLC ភ្លាមៗ។ មានប្រយោជន៍សម្រាប់ AV1 លើ iPhone ស៊េរីចាស់។",
  scenePreview: "រូបភាពឈុតលើរបារពេលវេលា",
  scenePreviewHint: "បង្កើតរូបតូចៗពេលអូសរបារនៅលើកុំព្យូទ័រ។",

  syncAll: "ធ្វើសមកាលកម្មវីដេអូទាំងអស់",
  startingSync: "កំពុងចាប់ផ្តើម…",
  syncQueued: "កំពុងរង់ចាំដំណើរការ",
  syncConfirm: "ចាប់ផ្តើមធ្វើសមកាលកម្មវីដេអូទាំងអស់ឥឡូវនេះឬ? វាត្រូវចំណាយពេលពីរបីនាទី។",
  syncAlreadyQueued: "មានការធ្វើសមកាលកម្មកំពុងដំណើរការរួចហើយ។",
  syncStartedHint: "បានចាប់ផ្តើមហើយ។ សូមផ្ទុកបញ្ជីឡើងវិញប៉ុន្មាននាទីទៀត។",
  syncTokenRejected: "លេខកូដមិនត្រឹមត្រូវ។ សូមចាក់សោ រួចចូលម្តងទៀត។",
  syncGettingReady: "កំពុងរៀបចំ",
  syncInProgress: "កំពុងធ្វើសមកាលកម្ម",
  syncComplete: "ធ្វើសមកាលកម្មរួចរាល់",
  syncNeedsAttention: "មានបញ្ហាពេលធ្វើសមកាលកម្ម",
  refreshingLibrary: "កំពុងធ្វើបច្ចុប្បន្នភាពបណ្ណាល័យ",
  refreshingSegments: "កំពុងធ្វើបច្ចុប្បន្នភាពតំណភ្ជាប់វីដេអូ",
  dismissSync: "បិទសារ",
  preparingStream: "កំពុងរៀបចំវីដេអូ",
  checkingOpening: "កំពុងពិនិត្យ និងបើកកម្មវិធីចាក់…",
  couldNotPrepare: "មិនអាចរៀបចំវីដេអូបានទេ",
  cancel: "បោះបង់",
  videosLabel: "វីដេអូ",
  failedLabel: "បរាជ័យ",
  preparingVideoPrefix: "កំពុងរៀបចំ",
  expiredSyncing: "តំណភ្ជាប់ផុតកំណត់។ កំពុងធ្វើបច្ចុប្បន្នភាពមុនចាក់…",
  alreadySyncingWait: "កំពុងធ្វើសមកាលកម្មរួចហើយ។ សូមរង់ចាំបន្តិច…",

  noStreamSelected: "មិនទាន់ជ្រើសវីដេអូ",
  linkExpiredRefreshing: "តំណភ្ជាប់វីដេអូផុតកំណត់ — កំពុងធ្វើបច្ចុប្បន្នភាព និងបន្តចាក់…",
  playing: "កំពុងចាក់",
  playbackFailed: "មិនអាចចាក់បានទេ",
  openedInVlc: "បានបើកក្នុង VLC",
  saved: "បានរក្សាទុក",
  copyLink: "ចម្លងតំណ",
  copied: "បានចម្លង",
  shortcuts: "គ្រាប់ចុចកាត់",
  diagnostics: "ពិនិត្យបច្ចេកទេស",
  hideDebug: "លាក់ព័ត៌មាន",
  deleteBtn: "លុប",
  openInVlc: "បើកក្នុង VLC",
  openInVlcAgain: "បើកក្នុង VLC ម្តងទៀត",
  tryAgain: "ព្យាយាមម្តងទៀត",
  nextStream: "វីដេអូបន្ទាប់",
  debugInfo: "ព័ត៌មានបច្ចេកទេស",
  copiedDebug: "បានចម្លង",
  fit: "សមអេក្រង់",
  fill: "ពេញអេក្រង់",
  loop: "ចាក់ឡើងវិញ",
  loopOn: "បានបើកចាក់ឡើងវិញ",
  loopOff: "បានបិទចាក់ឡើងវិញ",
  sleep: "កំណត់ម៉ោងបិទ",
  sleepOff: "បានបិទម៉ោងកំណត់",
  sleepEndOfVideo: "ចប់វីដេអូ",
  sleepSetPrefix: "បិទក្នុង",
  sleepPaused: "បានផ្អាកវីដេអូតាមម៉ោងកំណត់",
  sleepEndedPause: "ឈប់ក្រោយចប់វីដេអូនេះ",
  sleepMinutesShort: "នាទី",
  speed2x: "ល្បឿន 2×",
  upNextIn: "ចាក់បន្ទាប់ក្នុង",
  upNext: "វីដេអូបន្ទាប់",
  playNext: "ចាក់បន្ទាប់",
  nowPlaying: "កំពុងចាក់",
  queueEmpty: "មិនមានវីដេអូក្នុងបញ្ជីទេ។",
  queueNoMatch: "រកមិនឃើញវីដេអូក្នុងបញ្ជីទេ។",
  filterQueue: "ស្វែងរកក្នុងបញ្ជី…",
  seekTimeline: "របារពេលវេលា",
  rewind10: "ថយក្រោយ 10 វិនាទី (J)",
  forward10: "ទៅមុខ 10 វិនាទី (L)",
  mute: "បិទសំឡេង (M)",
  unmute: "បើកសំឡេង (M)",
  volume: "កម្រិតសំឡេង",
  pip: "រូបភាពក្នុងរូបភាព",
  theater: "ម៉ូដរោងកុន (T)",
  exitTheater: "ចេញពីម៉ូដរោងកុន (T)",
  fullscreen: "ពេញអេក្រង់ (F)",
  exitFullscreen: "ចេញពីពេញអេក្រង់ (F)",
  playbackSpeed: "ល្បឿនចាក់",
  aspectRatio: "ប្តូរទំហំបង្ហាញ (Z)",
  pauseVideo: "ផ្អាក (K)",
  playVideo: "ចាក់ (K)",
  shortcutPlayPause: "ចាក់ / ផ្អាក",
  shortcutSeek: "រំកិល ±10 វិ",
  shortcutMute: "បិទសំឡេង",
  shortcutFullscreen: "ពេញអេក្រង់",
  shortcutTheater: "ម៉ូដរោងកុន",
  shortcutFit: "សម / ពេញ",
  shortcutLoop: "ចាក់ឡើងវិញ",
  shortcutHold2x: "ចុចសង្កត់",
  shortcutDoubleTap: "ចុចពីរដងគែម",
  shortcutHoldDesc: "ល្បឿន 2×",
  shortcutDoubleTapDesc: "±10 វិ",

  deletePermanent: "មិនអាចត្រឡប់ក្រោយបានទេ",
  deleteConfirmTitle: "លុបវីដេអូនេះមែនទេ?",
  deleteConfirmBody: "នឹងត្រូវលុបចេញពីបណ្ណាល័យជាអចិន្ត្រៃយ៍។",
  deleteAction: "លុបវីដេអូ",
  deleting: "កំពុងលុប…",

  privateLibrary: "បណ្ណាល័យឯកជន",
  gateSubtitle: "សូមបញ្ចូលលេខកូដចូលប្រើ ដើម្បីបន្ត។",
  accessTokenLabel: "លេខកូដចូលប្រើ",
  accessTokenPlaceholder: "បិទភ្ជាប់លេខកូដរបស់អ្នក",
  showToken: "បង្ហាញលេខកូដ",
  hideToken: "លាក់លេខកូដ",
  unlock: "បើកសោ",
  tokenRejected: "លេខកូដមិនត្រឹមត្រូវ។ សូមព្យាយាមម្តងទៀត។",
};

// Natural, idiomatic Vietnamese as used in modern streaming apps.
const VI: Dictionary = {
  home: "Trang chủ",
  newTab: "Mới nhất",
  library: "Thư viện",
  search: "Tìm kiếm",
  lock: "Khóa",
  lockLibrary: "Khóa thư viện",
  settings: "Cài đặt",
  appearance: "Giao diện",
  searchLibrary: "Tìm trong thư viện…",
  searchStreamsLabel: "Tìm kiếm video",
  closeSettings: "Đóng cài đặt",
  primaryNavLabel: "Điều hướng chính",
  mainNavLabel: "Chính",

  featured: "Nổi bật",
  preparingLibrary: "Đang chuẩn bị thư viện",
  play: "Phát",
  playNow: "Phát",
  myList: "Danh sách",
  inMyList: "Đã lưu",
  browseLibrary: "Xem thư viện",
  shuffle: "Ngẫu nhiên",
  readyToWatch: "Sẵn sàng phát ngay.",
  emptyHeroTitle: "Thư viện đang trống",
  emptyHeroSub: "Đồng bộ thư viện trong phần Cài đặt để bắt đầu.",
  untitledStream: "Video chưa đặt tên",
  addedPrefix: "Thêm ngày",
  statusPrefix: "Trạng thái:",
  prevSlide: "Video nổi bật trước",
  nextSlide: "Video nổi bật tiếp",
  pauseSlideshow: "Tạm dừng trình chiếu",
  resumeSlideshow: "Tiếp tục trình chiếu",

  continueWatching: "Xem tiếp",
  recentlyAdded: "Mới thêm",
  justAddedFallback: "Vừa thêm",
  holdPreviewHint: "Nhấn giữ thẻ để xem trước nhanh",
  searchCatalogPlaceholder: "Tìm tên phim, độ phân giải hoặc ID",
  clearSearch: "Xóa tìm kiếm",
  sort: "Sắp xếp",
  sortDefault: "Mặc định",
  sortNewest: "Mới nhất",
  sortTitle: "Tên A–Z",
  allQualities: "Mọi độ phân giải",
  unwatchedOnly: "Chưa xem",
  reset: "Đặt lại",
  clearFilters: "Xóa bộ lọc",
  watched: "Đã xem",
  watchedPct: "đã xem",
  resume: "Tiếp tục",
  timeLeft: "còn lại",
  preview: "Xem trước",
  stop: "Dừng",
  loadingPreview: "Đang tải xem trước…",
  scene: "Cảnh",
  noMatchingStreams: "Không tìm thấy video phù hợp",
  noMatchingHint: "Thử xóa từ khóa hoặc đổi bộ lọc chất lượng.",
  emptyLibrary: "Thư viện đang trống",
  emptyLibraryHint: "Đồng bộ thư viện trong Cài đặt để tải video.",
  loadErrorTitle: "Không thể tải thư viện",
  retry: "Thử lại",
  ofCount: "trên",
  readyToStream: "Sẵn sàng phát",
  streamFallback: "Video",
  removeFromContinue: "Xóa khỏi mục Xem tiếp",
  saveToMyList: "Lưu vào danh sách",
  removeFromMyList: "Bỏ khỏi danh sách",
  playLivePreview: "Xem trước nhanh",
  stopLivePreview: "Dừng xem trước",
  scrollPrev: "Cuộn về trước",
  scrollNext: "Cuộn tiếp",
  loadMore: "Tải thêm",
  loadingMore: "Đang tải…",

  savedOnDevice: "Lưu trên thiết bị này",
  themeLabel: "Giao diện",
  themeSystem: "Hệ thống",
  themeLight: "Sáng",
  themeDark: "Tối",
  surfaceLabel: "Chất liệu",
  surfaceGlass: "Kính lỏng",
  surfaceSolid: "Nền đặc",
  languageLabel: "Ngôn ngữ",
  librarySection: "Thư viện",
  playbackSection: "Phát video",
  keepAwake: "Giữ màn hình luôn sáng",
  keepAwakeHint: "Ngăn điện thoại tự tắt màn hình trong lúc đang xem.",
  allowDelete: "Cho phép xóa video",
  allowDeleteHint: "Hiện nút xóa trên thẻ và trình phát. Luôn hỏi xác nhận trước khi xóa.",
  autoVlc: "Tự động mở bằng VLC",
  autoVlcHint: "Chuyển thẳng video sang VLC. Hữu ích khi phát AV1 trên iPhone đời cũ.",
  scenePreview: "Xem trước khung hình khi tua",
  scenePreviewHint: "Tạo ảnh thu nhỏ dọc thanh tua trên máy tính.",

  syncAll: "Đồng bộ tất cả video",
  startingSync: "Đang khởi chạy…",
  syncQueued: "Đã xếp hàng đồng bộ",
  syncConfirm: "Bắt đầu đồng bộ toàn bộ video trên GitHub? Sẽ mất vài phút.",
  syncAlreadyQueued: "Đang có tác vụ đồng bộ chạy rồi; không tạo trùng.",
  syncStartedHint: "Đã bắt đầu đồng bộ. Tải lại danh sách sau vài phút.",
  syncTokenRejected: "Mã truy cập không hợp lệ. Vui lòng khóa và đăng nhập lại.",
  syncGettingReady: "Đang chuẩn bị",
  syncInProgress: "Đang đồng bộ",
  syncComplete: "Đồng bộ hoàn tất",
  syncNeedsAttention: "Đồng bộ cần kiểm tra",
  refreshingLibrary: "Đang làm mới thư viện",
  refreshingSegments: "Đang làm mới liên kết phát",
  dismissSync: "Đóng thông báo",
  preparingStream: "Đang chuẩn bị video",
  checkingOpening: "Đang kiểm tra và mở trình phát…",
  couldNotPrepare: "Không thể chuẩn bị video",
  cancel: "Hủy",
  videosLabel: "video",
  failedLabel: "lỗi",
  preparingVideoPrefix: "Đang chuẩn bị",
  expiredSyncing: "Liên kết đã hết hạn. Đang đồng bộ lại trước khi phát…",
  alreadySyncingWait: "Đang có tiến trình đồng bộ. Chờ chút nhé…",

  noStreamSelected: "Chưa chọn video",
  linkExpiredRefreshing: "Liên kết đã hết hạn — đang làm mới và phát tiếp…",
  playing: "Đang phát",
  playbackFailed: "Phát thất bại",
  openedInVlc: "Đã mở bằng VLC",
  saved: "Đã lưu",
  copyLink: "Sao chép liên kết",
  copied: "Đã sao chép",
  shortcuts: "Phím tắt",
  diagnostics: "Thông tin kỹ thuật",
  hideDebug: "Ẩn gỡ lỗi",
  deleteBtn: "Xóa",
  openInVlc: "Mở bằng VLC",
  openInVlcAgain: "Mở lại bằng VLC",
  tryAgain: "Thử lại",
  nextStream: "Video tiếp theo",
  debugInfo: "Thông tin gỡ lỗi",
  copiedDebug: "Đã chép gỡ lỗi",
  fit: "Vừa khung",
  fill: "Lấp đầy",
  loop: "Lặp lại",
  loopOn: "Đã bật lặp lại",
  loopOff: "Đã tắt lặp lại",
  sleep: "Hẹn giờ tắt",
  sleepOff: "Đã tắt hẹn giờ",
  sleepEndOfVideo: "Hết video",
  sleepSetPrefix: "Tắt sau",
  sleepPaused: "Đã tạm dừng theo hẹn giờ",
  sleepEndedPause: "Hẹn giờ: dừng khi hết video này",
  sleepMinutesShort: "ph",
  speed2x: "Tốc độ 2×",
  upNextIn: "Phát tiếp sau",
  upNext: "Tiếp theo",
  playNext: "Phát tiếp",
  nowPlaying: "Đang phát",
  queueEmpty: "Hàng chờ đang trống.",
  queueNoMatch: "Không tìm thấy video trong hàng chờ.",
  filterQueue: "Lọc danh sách chờ…",
  seekTimeline: "Thanh tua video",
  rewind10: "Tua lùi 10 giây (J)",
  forward10: "Tua tới 10 giây (L)",
  mute: "Tắt tiếng (M)",
  unmute: "Bật tiếng (M)",
  volume: "Âm lượng",
  pip: "Hình trong hình",
  theater: "Chế độ rạp phim (T)",
  exitTheater: "Thoát chế độ rạp phim (T)",
  fullscreen: "Toàn màn hình (F)",
  exitFullscreen: "Thoát toàn màn hình (F)",
  playbackSpeed: "Tốc độ phát",
  aspectRatio: "Chuyển Vừa khung / Lấp đầy (Z)",
  pauseVideo: "Tạm dừng (K)",
  playVideo: "Phát (K)",
  shortcutPlayPause: "Phát / tạm dừng",
  shortcutSeek: "Tua ±10 giây",
  shortcutMute: "Tắt tiếng",
  shortcutFullscreen: "Toàn màn hình",
  shortcutTheater: "Rạp phim",
  shortcutFit: "Vừa / Lấp đầy",
  shortcutLoop: "Lặp lại",
  shortcutHold2x: "Giữ màn hình",
  shortcutDoubleTap: "Chạm đúp hai bên",
  shortcutHoldDesc: "Tốc độ 2×",
  shortcutDoubleTapDesc: "±10 giây",

  deletePermanent: "Không thể hoàn tác",
  deleteConfirmTitle: "Xóa video này?",
  deleteConfirmBody: "sẽ bị xóa vĩnh viễn khỏi thư viện của bạn.",
  deleteAction: "Xóa video",
  deleting: "Đang xóa…",

  privateLibrary: "Thư viện riêng tư",
  gateSubtitle: "Nhập mã truy cập để tiếp tục.",
  accessTokenLabel: "Mã truy cập",
  accessTokenPlaceholder: "Dán mã truy cập của bạn",
  showToken: "Hiện mã truy cập",
  hideToken: "Ẩn mã truy cập",
  unlock: "Mở khóa",
  tokenRejected: "Mã không hợp lệ. Vui lòng thử lại.",
};

// Natural, crisp Simplified Chinese as used in top Chinese streaming apps.
const ZH: Dictionary = {
  home: "首页",
  newTab: "最新",
  library: "片库",
  search: "搜索",
  lock: "锁定",
  lockLibrary: "锁定片库",
  settings: "设置",
  appearance: "外观",
  searchLibrary: "搜索片库…",
  searchStreamsLabel: "搜索影片",
  closeSettings: "关闭设置",
  primaryNavLabel: "主导航",
  mainNavLabel: "导航",

  featured: "精选推荐",
  preparingLibrary: "正在加载片库",
  play: "播放",
  playNow: "播放",
  myList: "我的片单",
  inMyList: "已在片单",
  browseLibrary: "浏览片库",
  shuffle: "换一批",
  readyToWatch: "点击即可流畅播放。",
  emptyHeroTitle: "片库暂无影片",
  emptyHeroSub: "请先在设置中同步片库。",
  untitledStream: "未命名影片",
  addedPrefix: "添加于",
  statusPrefix: "状态：",
  prevSlide: "上一部精选",
  nextSlide: "下一部精选",
  pauseSlideshow: "暂停轮播",
  resumeSlideshow: "继续轮播",

  continueWatching: "继续观看",
  recentlyAdded: "最新上线",
  justAddedFallback: "刚刚添加",
  holdPreviewHint: "长按卡片可快速预览片段",
  searchCatalogPlaceholder: "搜索片名、画质或编号",
  clearSearch: "清空搜索",
  sort: "排序",
  sortDefault: "默认顺序",
  sortNewest: "最新优先",
  sortTitle: "按名称排序",
  allQualities: "全部画质",
  unwatchedOnly: "仅看未播",
  reset: "重置",
  clearFilters: "清除筛选",
  watched: "已看",
  watchedPct: "已看",
  resume: "续播",
  timeLeft: "剩余",
  preview: "预览",
  stop: "停止",
  loadingPreview: "正在加载预览…",
  scene: "片段",
  noMatchingStreams: "未找到匹配的影片",
  noMatchingHint: "试试清空关键词或切换画质筛选。",
  emptyLibrary: "片库暂无影片",
  emptyLibraryHint: "请在设置中同步片库以加载影片。",
  loadErrorTitle: "无法加载片库",
  retry: "重试",
  ofCount: "/",
  readyToStream: "可播放",
  streamFallback: "影片",
  removeFromContinue: "从继续观看中移除",
  saveToMyList: "加入片单",
  removeFromMyList: "移出片单",
  playLivePreview: "播放预览",
  stopLivePreview: "停止预览",
  scrollPrev: "向左滚动",
  scrollNext: "向右滚动",
  loadMore: "加载更多",
  loadingMore: "正在加载…",

  savedOnDevice: "仅保存在此设备",
  themeLabel: "外观",
  themeSystem: "跟随系统",
  themeLight: "浅色",
  themeDark: "深色",
  surfaceLabel: "材质风格",
  surfaceGlass: "液态玻璃",
  surfaceSolid: "纯净实体",
  languageLabel: "语言",
  librarySection: "片库管理",
  playbackSection: "播放设置",
  keepAwake: "播放时保持屏幕常亮",
  keepAwakeHint: "防止手机在观看视频期间自动熄屏。",
  allowDelete: "允许删除影片",
  allowDeleteHint: "在卡片和播放器显示删除按钮，删除前始终需要确认。",
  autoVlc: "自动在 VLC 中打开",
  autoVlcHint: "直接跳转至 VLC 播放，适合老款 iPhone 播放 AV1 视频。",
  scenePreview: "进度条缩略图预览",
  scenePreviewHint: "在电脑端后台生成进度条预览图。",

  syncAll: "同步全部影片",
  startingSync: "正在启动…",
  syncQueued: "已加入同步队列",
  syncConfirm: "确定在 GitHub 上同步全部影片？大约需要几分钟。",
  syncAlreadyQueued: "已有同步任务正在运行，未重复启动。",
  syncStartedHint: "已开始同步，请几分钟后刷新列表。",
  syncTokenRejected: "访问令牌无效，请锁定后重新登录。",
  syncGettingReady: "正在准备",
  syncInProgress: "正在同步",
  syncComplete: "同步完成",
  syncNeedsAttention: "同步需要注意",
  refreshingLibrary: "正在刷新片库",
  refreshingSegments: "正在刷新播放源",
  dismissSync: "关闭提示",
  preparingStream: "正在准备影片",
  checkingOpening: "正在校验并打开播放器…",
  couldNotPrepare: "无法准备播放",
  cancel: "取消",
  videosLabel: "部影片",
  failedLabel: "失败",
  preparingVideoPrefix: "正在准备",
  expiredSyncing: "链接已过期，正在重新同步…",
  alreadySyncingWait: "正在同步中，请稍候…",

  noStreamSelected: "未选择影片",
  linkExpiredRefreshing: "播放链接已过期 — 正在刷新并继续播放…",
  playing: "正在播放",
  playbackFailed: "播放失败",
  openedInVlc: "已在 VLC 中打开",
  saved: "已收藏",
  copyLink: "复制链接",
  copied: "已复制",
  shortcuts: "快捷键",
  diagnostics: "诊断信息",
  hideDebug: "隐藏调试",
  deleteBtn: "删除",
  openInVlc: "用 VLC 打开",
  openInVlcAgain: "再次用 VLC 打开",
  tryAgain: "重试",
  nextStream: "下一部",
  debugInfo: "调试信息",
  copiedDebug: "已复制调试信息",
  fit: "适应",
  fill: "填充",
  loop: "循环",
  loopOn: "已开启单集循环",
  loopOff: "已关闭单集循环",
  sleep: "定时关闭",
  sleepOff: "已关闭定时",
  sleepEndOfVideo: "播完本片",
  sleepSetPrefix: "将在",
  sleepPaused: "定时关闭已暂停播放",
  sleepEndedPause: "定时关闭：本片播完后暂停",
  sleepMinutesShort: "分钟",
  speed2x: "2× 倍速",
  upNextIn: "即将播放",
  upNext: "接下来播放",
  playNext: "播放下一部",
  nowPlaying: "正在播放",
  queueEmpty: "播放队列为空。",
  queueNoMatch: "队列中没有匹配的影片。",
  filterQueue: "筛选队列…",
  seekTimeline: "播放进度条",
  rewind10: "快退 10 秒 (J)",
  forward10: "快进 10 秒 (L)",
  mute: "静音 (M)",
  unmute: "取消静音 (M)",
  volume: "音量",
  pip: "画中画",
  theater: "影院模式 (T)",
  exitTheater: "退出影院模式 (T)",
  fullscreen: "全屏 (F)",
  exitFullscreen: "退出全屏 (F)",
  playbackSpeed: "播放倍速",
  aspectRatio: "切换适应 / 填充 (Z)",
  pauseVideo: "暂停 (K)",
  playVideo: "播放 (K)",
  shortcutPlayPause: "播放 / 暂停",
  shortcutSeek: "快进退 ±10 秒",
  shortcutMute: "静音",
  shortcutFullscreen: "全屏",
  shortcutTheater: "影院模式",
  shortcutFit: "适应 / 填充",
  shortcutLoop: "循环播放",
  shortcutHold2x: "长按画面",
  shortcutDoubleTap: "双击两侧",
  shortcutHoldDesc: "2× 倍速",
  shortcutDoubleTapDesc: "±10 秒",

  deletePermanent: "此操作无法撤销",
  deleteConfirmTitle: "删除这部影片？",
  deleteConfirmBody: "将从你的片库中永久删除。",
  deleteAction: "删除影片",
  deleting: "正在删除…",

  privateLibrary: "私人片库",
  gateSubtitle: "请输入访问令牌以继续。",
  accessTokenLabel: "访问令牌",
  accessTokenPlaceholder: "粘贴你的访问令牌",
  showToken: "显示令牌",
  hideToken: "隐藏令牌",
  unlock: "解锁",
  tokenRejected: "令牌无效，请重试。",
};

const DICTIONARIES: Record<Lang, Dictionary> = { en: EN, km: KM, vi: VI, zh: ZH };

export function isValidLang(value: unknown): value is Lang {
  return value === "en" || value === "km" || value === "vi" || value === "zh";
}

export function formatLocalizedDate(value: string | undefined, lang: Lang): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  try {
    return d.toLocaleDateString(LOCALE_MAP[lang], { year: "numeric", month: "short", day: "numeric" });
  } catch {
    return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }
}

interface I18nValue {
  lang: Lang;
  setLang: (next: Lang) => void;
  t: Dictionary;
}

const I18nContext = createContext<I18nValue>({
  lang: "en",
  setLang: () => {},
  t: EN,
});

function applyHtmlLang(lang: Lang) {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : lang;
}

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      if (isValidLang(saved)) {
        setLangState(saved);
        applyHtmlLang(saved);
      }
    } catch {}
  }, []);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    applyHtmlLang(next);
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {}
  }, []);

  const value = useMemo(() => ({ lang, setLang, t: DICTIONARIES[lang] }), [lang, setLang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}
