/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unused-vars */
"use client";
import Image from "next/image";
import { SetStackPassword } from "./EmailAccess";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
const Lists=dynamic(()=>import("./Lists").then(m=>m.Lists));
import {day,type Result} from "@/lib/discovery";
const Discovery=dynamic(()=>import("./Discovery"),{loading:()=> <div className="grid grid-cols-2 sm:grid-cols-4 gap-4" role="status" aria-label="Loading Discover">{[1,2,3,4].map(i=><div key={i} className="rounded-xl aspect-[2/3] bg-white/10"/>)}</div>});
const CatalogShelf=dynamic(()=>import("./CatalogShelf").then(m=>m.CatalogShelf));
import { StackMark, StackNavigation } from "./StackNavigation";
const LibraryCharts=dynamic(()=>import("./LibraryCharts").then(m=>m.LibraryCharts));
import StackDialog from "./StackDialog";
import { completionDay, statsDate, minutesLabel, timeKey } from "@/lib/seriesMinutes";
import {useRuntimeStats} from "./TimeStats";
import { tmdbSearch, tmdbDetails } from "@/lib/stackCatalog";
import {normTitle, similarityScore, topTags} from "@/lib/stackMatching";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import type {StackImportCandidate} from "@/lib/stackImporters";
import {
  DndContext,
  DragEndEvent,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";

/* ================= TYPES ================= */

type MediaType = "movie" | "tv" | "anime" | "manga" | "book" | "game";
type GroupMode = "none" | "day" | "month" | "year";
type SortMode = "newest" | "oldest" | "title" | "rating_high" | "rating_low" | "updated" | "favorites";
type RatingFormat = "ten" | "five" | "stars" | "percent";
type StackColorTheme = "midnight" | "ocean" | "emerald" | "violet" | "rose" | "amber";
type StackLibraryStyle = "detailed" | "poster" | "classic";
type StackPosterSize = "small" | "medium" | "large";
type StackSurfaceStyle = "glass";
type StackCornerStyle = "rounded" | "square";

export type StackView =
  | "all"
  | "completed"
  | "in_progress"
  | "planned"
  | "dropped"
  | "stats"
  | "add"
  | "friends"
  | "feed"
  | "discover"
  | "feedback"
  | "settings";

export const STATUSES = [
  { id: "completed", label: "Completed" },
  { id: "in_progress", label: "In Progress" },
  { id: "planned", label: "Planned" },
  { id: "dropped", label: "Dropped" },
] as const;

type Status = (typeof STATUSES)[number]["id"];
type FriendLibraryStatusFilter = "all" | Status;

export type MediaItem = {
  releaseDate?: string;
  bookKey?: string;
  id: string;
  title: string;
  type: MediaType;

  rating?: number;
  posterUrl?: string;
  posterOverrideUrl?: string;

  tmdbId?: number;
  tmdbType?: "movie" | "tv";
  igdbId?: number;
  anilistId?: number;
  anilistType?: "ANIME" | "MANGA";

  inTheaters?: boolean;
  dateFinished?: string;
  notes?: string;
  rewatchCount?: number;
  runtime?: number;
  runtimeUnit?: "episode";
  loggedMinutes?: number;
  status: Status;
  tags: string[];
  createdAt: string;
  updatedAt?: string;
  favorite?: boolean;
  isPrivate?: boolean;
  withFriendIds?: string[];

  progressCur?: number;
  progressTotal?: number;
  progressCurOverride?: number;
  progressTotalOverride?: number;

  hoursPlayed?: number;

  importSource?: "paste" | "myanimelist" | "letterboxd";
  importExternalId?: string;
  importedAt?: string;
  importYearMonth?: string;
};

const UNKNOWN_FINISH_DATE = "0/0/0000";

function isUnknownFinishDate(value?: string) {
  return String(value || "").trim() === UNKNOWN_FINISH_DATE;
}

function isKnownFinishDate(value?: string) {
  const clean = String(value || "").trim();
  if (!clean || isUnknownFinishDate(clean)) return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(clean);
}

function normalizeImportYearMonth(value?: string) {
  const clean = String(value || "").trim();
  const match = clean.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  return match ? `${match[1]}-${match[2]}` : "";
}

function importYearMonthTimelineDate(value?: string) {
  const normalized = normalizeImportYearMonth(value);
  return normalized ? `${normalized}-01` : "";
}

function importYearMonthLabel(value?: string) {
  const normalized = normalizeImportYearMonth(value);
  if (!normalized) return "";

  const [year, month] = normalized.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, 1));
  return date.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function finishDateInputValue(value?: string) {
  return isUnknownFinishDate(value) ? "" : String(value || "");
}

function finishDateDisplayLabel(item: MediaItem, emptyLabel = "No date") {
  if (isKnownFinishDate(item.dateFinished)) return String(item.dateFinished);

  const monthLabel = importYearMonthLabel(item.importYearMonth);
  if (monthLabel) return monthLabel;

  if (isUnknownFinishDate(item.dateFinished)) return UNKNOWN_FINISH_DATE;
  return String(item.dateFinished || emptyLabel);
}

function timelineDateForItem(item: MediaItem) {
  if (isKnownFinishDate(item.dateFinished)) return String(item.dateFinished);

  // Smart Paste can know the month/year even when the exact day was never tracked.
  // Use the first of that month only as an internal timeline anchor; the UI never
  // presents it as an exact completion day.
  const monthTimeline = importYearMonthTimelineDate(item.importYearMonth);
  if (monthTimeline) return monthTimeline;

  // 0/0/0000 means the completion date is genuinely unknown, so it must not fall
  // back to the import timestamp and inflate the month in which the import occurred.
  if (isUnknownFinishDate(item.dateFinished)) return "";

  return String(item.dateFinished ?? item.createdAt ?? "");
}

type IgdbSearchResponse = {
  results: Array<{ id: number; name: string; coverUrl?: string; genres?: string[] }>;
  error?: string;
};

type AnilistSearchResponse = {
  results: Array<{ aliases?:string[]; date?:string; id: number; title: string; coverUrl?: string; genres?: string[] }>;
  error?: string;
};

type StackBackupFileV1 = {
  format: "stack-backup";
  version: 1;
  exportedAt: string;
  sourceUserId: string;
  sourceEmail?: string;
  data: Record<string, any> & {
    items: MediaItem[];
    settings: StackSettings;
    feedback: FeedbackEntry[];
  };
  browserPreferences?: {
    boardView?: boolean;
  };
};

type PendingStackBackup = {
  fileName: string;
  backup: StackBackupFileV1;
};

type Suggestion = {
  aliases?:string[];
  releaseDate?: string; bookKey?: string;
  key: string;
  provider: "tmdb" | "igdb" | "anilist" | "openlibrary";
  title: string;
  subtitle?: string;
  posterUrl?: string;
  tags?: string[];
  runtime?: number;
  progressTotal?: number;
  tmdbId?: number;
  tmdbType?: "movie" | "tv";
  igdbId?: number;
  anilistId?: number;
  anilistType?: "ANIME" | "MANGA";
};

type StackSettings = {
  startPage?: string;
  displayName?: string;
  usernameTag?: string;
  profileBio?: string;
  soundEffects?: boolean;
  soundVolume?: number;
  ratingFormat?: RatingFormat;
  colorTheme?: StackColorTheme;
  friendNicknames?: Record<string, string>;

  showRatingsToFriends?: boolean;
  showNotesToFriends?: boolean;
  showTagsToFriends?: boolean;
  showProfileBioToFriends?: boolean;

  compactMode?: boolean;
  defaultBoardView?: "board" | "list";
  defaultAddStatus?: Status;

  libraryStyle?: StackLibraryStyle;
  posterSize?: StackPosterSize;
  surfaceStyle?: StackSurfaceStyle;
  cornerStyle?: StackCornerStyle;
  bannerImageUrl?: string;
  backgroundImageUrl?: string;
  reduceMotion?: boolean;
  showListRating?: boolean;
  showListType?: boolean;
  showListProgress?: boolean;
  showListNotes?: boolean;
  showListTags?: boolean;
};

type FeedbackEntry = {
  id: string;
  type: "suggestion" | "problem";
  message: string;
  createdAt: string;
  status?: "new" | "reviewed" | "done";
};

type ActivityEntry = {
  id: string;
  actorId: string;
  actorName: string;
  itemTitle: string;
  itemType: MediaType;
  status: Status;
  date: string;
  favorite?: boolean;
};

type AdminFeedbackEntry = FeedbackEntry & {
  userId: string;
  userLabel: string;
};

type AdminMemberOverview = {
  id: string;
  email?: string | null;
  createdAt?: string | null;
  lastSignInAt?: string | null;
  emailConfirmedAt?: string | null;
  username?: string | null;
  profileDisplayName?: string | null;
  settings: StackSettings;
  items: MediaItem[];
  feedback: FeedbackEntry[];
  friendCount: number;
  incomingPending: number;
  outgoingPending: number;
};

type AdminOverviewResponse = {
  generatedAt: string;
  summary: {
    members: number;
    mediaItems: number;
    privateItems: number;
    publicItems: number;
    completedItems: number;
    pendingFriendRequests: number;
    friendships: number;
    feedbackItems: number;
  };
  members: AdminMemberOverview[];
};

const LOCAL_BACKUP_KEY = "stack-items-backup-v1";
const LOCAL_LAST_GOOD_KEY = "stack-items-backup-v1-last-good";
const LOCAL_BOARD_VIEW_KEY = "stack-board-view-v1";
const LOCAL_COLOR_THEME_KEY = "stack-color-theme-v1";
const LOCAL_BACKGROUND_IMAGE_KEY = "stack-background-image-v1";
const LOCAL_BANNER_IMAGE_KEY = "stack-banner-image-v1";
const LOCAL_LIBRARY_STYLE_KEY = "stack-library-style-v1";
const LOCAL_CORNER_STYLE_KEY = "stack-corner-style-v1";
const LOCAL_ACTIVE_USER_KEY = "stack-active-user-v1";
const SESSION_CONFIRMED_USER_KEY = "stack-session-confirmed-user-v1";
const SESSION_DISPLAY_CACHE_KEY = "stack-session-display-cache-v1";
const STACK_ADMIN_USER_IDS = ["a990813e-af9d-4e1c-a15d-2e9281128c71"];

function scopedLocalKey(base: string, uid?: string | null) {
  const cleanUid = String(uid ?? "").trim();
  return cleanUid ? `${base}:${cleanUid}` : base;
}

function backupKeyForUser(uid: string) {
  return scopedLocalKey(LOCAL_BACKUP_KEY, uid);
}

function lastGoodKeyForUser(uid: string) {
  return scopedLocalKey(LOCAL_LAST_GOOD_KEY, uid);
}

function loadLocalActiveUserId(): string {
  if (typeof window === "undefined") return "";
  try {
    return String(localStorage.getItem(LOCAL_ACTIVE_USER_KEY) ?? "").trim();
  } catch {
    return "";
  }
}

function saveLocalActiveUserId(uid?: string | null) {
  if (typeof window === "undefined") return;
  const cleanUid = String(uid ?? "").trim();
  try {
    if (cleanUid) localStorage.setItem(LOCAL_ACTIVE_USER_KEY, cleanUid);
    else localStorage.removeItem(LOCAL_ACTIVE_USER_KEY);
  } catch {}
}

function loadSessionConfirmedUserId(): string {
  if (typeof window === "undefined") return "";
  try {
    return String(sessionStorage.getItem(SESSION_CONFIRMED_USER_KEY) ?? "").trim();
  } catch {
    return "";
  }
}

function saveSessionConfirmedUserId(uid?: string | null) {
  if (typeof window === "undefined") return;
  const cleanUid = String(uid ?? "").trim();
  try {
    if (cleanUid) sessionStorage.setItem(SESSION_CONFIRMED_USER_KEY, cleanUid);
    else sessionStorage.removeItem(SESSION_CONFIRMED_USER_KEY);
  } catch {}
}

type SessionDisplayCache = {
  userId: string;
  items: MediaItem[];
  settings: StackSettings;
  feedback: FeedbackEntry[];
  cloudExtraData: Record<string, any>;
  savedAt: string;
};

function sessionDisplayCacheKeyForUser(uid: string) {
  return `${SESSION_DISPLAY_CACHE_KEY}:${uid}`;
}

function loadSessionDisplayCache(uid: string): SessionDisplayCache | null {
  if (typeof window === "undefined" || !uid) return null;
  try {
    const raw = sessionStorage.getItem(sessionDisplayCacheKeyForUser(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionDisplayCache;
    if (parsed?.userId !== uid || !Array.isArray(parsed?.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveSessionDisplayCache(
  uid: string,
  items: MediaItem[],
  settings: StackSettings,
  feedback: FeedbackEntry[],
  cloudExtraData: Record<string, any>
) {
  if (typeof window === "undefined" || !uid) return;
  try {
    const payload: SessionDisplayCache = {
      userId: uid,
      items,
      settings: normalizeSettings(settings),
      feedback,
      cloudExtraData,
      savedAt: new Date().toISOString(),
    };
    sessionStorage.setItem(sessionDisplayCacheKeyForUser(uid), JSON.stringify(payload));
  } catch {}
}

function parseBackupItems(raw: string | null): MediaItem[] | null {
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;

    const cleaned = parsed
      .filter((x) => x && typeof x.id === "string" && typeof x.title === "string")
      .map((x) => x as MediaItem);

    return cleaned;
  } catch {
    return null;
  }
}

function persistenceFingerprint(
  items: MediaItem[],
  settings: StackSettings,
  feedback: FeedbackEntry[]
) {
  try {
    return JSON.stringify({
      items,
      settings: normalizeSettings(settings),
      feedback,
    });
  } catch {
    return "";
  }
}

export const TYPE_LABEL: Record<MediaType, string> = {
  movie: "Movie",
  tv: "TV",
  anime: "Anime",
  manga: "Manga",
  book: "Book",
  game: "Game",
};

const PIE_COLORS = [
  "#22d3ee",
  "#f97316",
  "#a78bfa",
  "#84cc16",
  "#f43f5e",
  "#facc15",
  "#38bdf8",
  "#e879f9",
  "#10b981",
  "#ef4444",
];

const STACK_COLOR_THEME_OPTIONS: Array<{ value: StackColorTheme; label: string; description: string }> = [
  { value: "midnight", label: "Midnight", description: "Original blue-gray dark theme" },
  { value: "ocean", label: "Ocean", description: "Blue and cyan glow" },
  { value: "emerald", label: "Emerald", description: "Green glow" },
  { value: "violet", label: "Violet", description: "Purple glow" },
  { value: "rose", label: "Rose", description: "Pink-red glow" },
  { value: "amber", label: "Amber", description: "Gold glow" },
];

const STACK_COLOR_THEME_VALUES = STACK_COLOR_THEME_OPTIONS.map((t) => t.value);

function isStackColorTheme(value: unknown): value is StackColorTheme {
  return typeof value === "string" && STACK_COLOR_THEME_VALUES.includes(value as StackColorTheme);
}

function loadLocalColorTheme(uid?: string | null): StackColorTheme {
  if (typeof window === "undefined") return "midnight";

  const activeUid = String(uid ?? loadLocalActiveUserId()).trim();

  try {
    const stored = localStorage.getItem(scopedLocalKey(LOCAL_COLOR_THEME_KEY, activeUid));
    if (isStackColorTheme(stored)) return stored;
  } catch {}

  // Do not borrow another account's legacy appearance cache. Cloud settings will
  // populate the scoped key after the authenticated user is verified.
  return "midnight";
}

function saveLocalColorTheme(theme: StackColorTheme, uid?: string | null) {
  if (typeof window === "undefined") return;
  const activeUid = String(uid ?? loadLocalActiveUserId()).trim();
  if (!activeUid) return;

  try {
    localStorage.setItem(scopedLocalKey(LOCAL_COLOR_THEME_KEY, activeUid), theme);
  } catch {}
}

function loadLocalBackgroundImage(uid?: string | null): string {
  if (typeof window === "undefined") return "";
  const activeUid = String(uid ?? loadLocalActiveUserId()).trim();
  if (!activeUid) return "";

  try {
    return String(
      localStorage.getItem(scopedLocalKey(LOCAL_BACKGROUND_IMAGE_KEY, activeUid)) ?? ""
    ).trim();
  } catch {
    return "";
  }
}

function saveLocalBackgroundImage(url: string, uid?: string | null) {
  if (typeof window === "undefined") return;
  const activeUid = String(uid ?? loadLocalActiveUserId()).trim();
  if (!activeUid) return;

  const clean = String(url ?? "").trim();
  const key = scopedLocalKey(LOCAL_BACKGROUND_IMAGE_KEY, activeUid);
  try {
    if (clean) localStorage.setItem(key, clean);
    else localStorage.removeItem(key);
  } catch {}
}

function loadLocalBannerImage(uid?: string | null): string {
  if (typeof window === "undefined") return "";
  const activeUid = String(uid ?? loadLocalActiveUserId()).trim();
  if (!activeUid) return "";

  try {
    return String(
      localStorage.getItem(scopedLocalKey(LOCAL_BANNER_IMAGE_KEY, activeUid)) ?? ""
    ).trim();
  } catch {
    return "";
  }
}

function saveLocalBannerImage(url: string, uid?: string | null) {
  if (typeof window === "undefined") return;
  const activeUid = String(uid ?? loadLocalActiveUserId()).trim();
  if (!activeUid) return;

  const clean = String(url ?? "").trim();
  const key = scopedLocalKey(LOCAL_BANNER_IMAGE_KEY, activeUid);
  try {
    if (clean) localStorage.setItem(key, clean);
    else localStorage.removeItem(key);
  } catch {}
}


function loadLocalLibraryStyle(uid?: string | null): StackLibraryStyle | null {
  if (typeof window === "undefined") return null;
  const activeUid = String(uid ?? loadLocalActiveUserId()).trim();
  if (!activeUid) return null;

  try {
    const stored = localStorage.getItem(scopedLocalKey(LOCAL_LIBRARY_STYLE_KEY, activeUid));
    if (stored === "detailed" || stored === "poster" || stored === "classic") return stored;
  } catch {}

  return null;
}

function saveLocalLibraryStyle(style: StackLibraryStyle, uid?: string | null) {
  if (typeof window === "undefined") return;
  const activeUid = String(uid ?? loadLocalActiveUserId()).trim();
  if (!activeUid) return;

  try {
    localStorage.setItem(scopedLocalKey(LOCAL_LIBRARY_STYLE_KEY, activeUid), style);
  } catch {}

  try {
    document.documentElement.dataset.stackLibraryStyle = style;
  } catch {}
}

function loadLocalCornerStyle(uid?: string | null): StackCornerStyle | null {
  if (typeof window === "undefined") return null;
  const activeUid = String(uid ?? loadLocalActiveUserId()).trim();
  if (!activeUid) return null;
  try {
    const value = localStorage.getItem(scopedLocalKey(LOCAL_CORNER_STYLE_KEY, activeUid));
    return value === "square" || value === "rounded" ? value : null;
  } catch { return null; }
}

function saveLocalCornerStyle(style: StackCornerStyle, uid?: string | null) {
  if (typeof document !== "undefined") document.documentElement.dataset.stackCornerStyle = style;
  if (typeof window === "undefined") return;
  const activeUid = String(uid ?? loadLocalActiveUserId()).trim();
  if (!activeUid) return;
  try { localStorage.setItem(scopedLocalKey(LOCAL_CORNER_STYLE_KEY, activeUid), style); } catch {}
}

function applyStackBannerToDocument(urlValue: unknown) {
  if (typeof document === "undefined") return;

  const clean = typeof urlValue === "string" ? urlValue.trim() : "";
  const root = document.documentElement;

  if (!clean) {
    root.style.removeProperty("--stack-custom-banner-image");
    root.style.removeProperty("--stack-custom-banner-base");
    delete root.dataset.stackCustomBanner;
    return;
  }

  const cssUrl = JSON.stringify(clean);
  root.style.setProperty("--stack-custom-banner-image", `url(${cssUrl})`);
  root.style.setProperty("--stack-custom-banner-base", "#03060e");
  root.dataset.stackCustomBanner = "1";

  try {
    let preload = document.querySelector('link[data-stack-banner-preload="1"]') as HTMLLinkElement | null;
    if (!preload) {
      preload = document.createElement("link");
      preload.rel = "preload";
      preload.as = "image";
      preload.setAttribute("data-stack-banner-preload", "1");
      preload.setAttribute("fetchpriority", "high");
      document.head.appendChild(preload);
    }
    preload.href = clean;
  } catch {}
}

function applyStackBackgroundToDocument(urlValue: unknown) {
  if (typeof document === "undefined") return;

  const clean = typeof urlValue === "string" ? urlValue.trim() : "";
  const root = document.documentElement;

  if (!clean) {
    root.style.removeProperty("--stack-custom-background");
    root.style.removeProperty("background-color");
    root.style.removeProperty("background-image");
    root.style.removeProperty("background-position");
    root.style.removeProperty("background-size");
    root.style.removeProperty("background-repeat");
    root.style.removeProperty("background-attachment");
    delete root.dataset.stackCustomBackground;
    return;
  }

  const cssUrl = JSON.stringify(clean);
  const overlay = "linear-gradient(rgba(3, 6, 14, 0.76), rgba(3, 6, 14, 0.90))";

  // The final dark layer prevents the selected color theme from flashing through
  // while a remote production background image is still downloading.
  root.style.setProperty(
    "--stack-custom-background",
    `${overlay}, url(${cssUrl}) center / cover fixed, linear-gradient(#03060e, #03060e)`
  );

  // Paint the document root immediately too, before the Stack shell/CSS is ready.
  root.style.backgroundColor = "#03060e";
  root.style.backgroundImage = `${overlay}, url(${cssUrl})`;
  root.style.backgroundPosition = "center, center";
  root.style.backgroundSize = "cover, cover";
  root.style.backgroundRepeat = "no-repeat, no-repeat";
  root.style.backgroundAttachment = "fixed, fixed";
  root.dataset.stackCustomBackground = "1";
}

const STACK_COLOR_THEMES: Record<
  StackColorTheme,
  {
    bg: string;
    fg: string;
    surface: string;
    accent: string;
    good: string;
    goodBorder: string;
    bad: string;
    badBorder: string;
    focus: string;
    ring: string;
  }
> = {
  midnight: {
    bg: "radial-gradient(circle at top left, rgba(59,130,246,0.18), transparent 32%), radial-gradient(circle at top right, rgba(148,163,184,0.10), transparent 30%), #05070d",
    fg: "#e5e7eb",
    surface: "rgba(12, 18, 32, 0.78)",
    accent: "linear-gradient(135deg, rgba(37,99,235,0.28), rgba(17,24,39,0.78))",
    good: "rgba(16,185,129,0.22)",
    goodBorder: "rgba(16,185,129,0.35)",
    bad: "rgba(239,68,68,0.18)",
    badBorder: "rgba(239,68,68,0.32)",
    focus: "#64748b",
    ring: "rgba(255,255,255,0.10)",
  },
  ocean: {
    bg: "radial-gradient(circle at top left, rgba(34,211,238,0.20), transparent 34%), radial-gradient(circle at bottom right, rgba(59,130,246,0.18), transparent 30%), #031018",
    fg: "#e6fbff",
    surface: "rgba(6, 25, 38, 0.78)",
    accent: "linear-gradient(135deg, rgba(14,165,233,0.32), rgba(8,47,73,0.76))",
    good: "rgba(34,211,238,0.18)",
    goodBorder: "rgba(34,211,238,0.35)",
    bad: "rgba(244,63,94,0.18)",
    badBorder: "rgba(244,63,94,0.32)",
    focus: "#22d3ee",
    ring: "rgba(34,211,238,0.12)",
  },
  emerald: {
    bg: "radial-gradient(circle at top left, rgba(16,185,129,0.20), transparent 34%), radial-gradient(circle at bottom right, rgba(20,184,166,0.14), transparent 32%), #04120d",
    fg: "#ecfdf5",
    surface: "rgba(5, 30, 22, 0.78)",
    accent: "linear-gradient(135deg, rgba(16,185,129,0.30), rgba(6,78,59,0.75))",
    good: "rgba(16,185,129,0.24)",
    goodBorder: "rgba(16,185,129,0.40)",
    bad: "rgba(248,113,113,0.18)",
    badBorder: "rgba(248,113,113,0.32)",
    focus: "#10b981",
    ring: "rgba(16,185,129,0.12)",
  },
  violet: {
    bg: "radial-gradient(circle at top left, rgba(167,139,250,0.22), transparent 34%), radial-gradient(circle at bottom right, rgba(236,72,153,0.12), transparent 32%), #0b0714",
    fg: "#f5f3ff",
    surface: "rgba(27, 15, 49, 0.78)",
    accent: "linear-gradient(135deg, rgba(124,58,237,0.34), rgba(49,46,129,0.72))",
    good: "rgba(168,85,247,0.22)",
    goodBorder: "rgba(168,85,247,0.38)",
    bad: "rgba(244,63,94,0.18)",
    badBorder: "rgba(244,63,94,0.32)",
    focus: "#a78bfa",
    ring: "rgba(167,139,250,0.14)",
  },
  rose: {
    bg: "radial-gradient(circle at top left, rgba(244,63,94,0.20), transparent 34%), radial-gradient(circle at bottom right, rgba(251,113,133,0.14), transparent 32%), #14070b",
    fg: "#fff1f2",
    surface: "rgba(42, 13, 22, 0.78)",
    accent: "linear-gradient(135deg, rgba(225,29,72,0.32), rgba(76,5,25,0.74))",
    good: "rgba(244,63,94,0.20)",
    goodBorder: "rgba(244,63,94,0.36)",
    bad: "rgba(239,68,68,0.20)",
    badBorder: "rgba(239,68,68,0.34)",
    focus: "#fb7185",
    ring: "rgba(244,63,94,0.13)",
  },
  amber: {
    bg: "radial-gradient(circle at top left, rgba(245,158,11,0.20), transparent 34%), radial-gradient(circle at bottom right, rgba(217,119,6,0.14), transparent 32%), #120b03",
    fg: "#fffbeb",
    surface: "rgba(37, 24, 8, 0.78)",
    accent: "linear-gradient(135deg, rgba(217,119,6,0.30), rgba(69,26,3,0.74))",
    good: "rgba(245,158,11,0.22)",
    goodBorder: "rgba(245,158,11,0.38)",
    bad: "rgba(239,68,68,0.18)",
    badBorder: "rgba(239,68,68,0.32)",
    focus: "#f59e0b",
    ring: "rgba(245,158,11,0.13)",
  },
};

function stackThemeToCssVars(theme: (typeof STACK_COLOR_THEMES)[StackColorTheme]) {
  return {
    "--stack-theme-bg": theme.bg,
    "--stack-theme-fg": theme.fg,
    "--stack-theme-surface": theme.surface,
    "--stack-theme-accent": theme.accent,
    "--stack-theme-good": theme.good,
    "--stack-theme-good-border": theme.goodBorder,
    "--stack-theme-bad": theme.bad,
    "--stack-theme-bad-border": theme.badBorder,
    "--stack-theme-focus": theme.focus,
    "--stack-theme-ring": theme.ring,
  };
}

const STACK_COLOR_THEME_CSS_VARS: Record<StackColorTheme, Record<string, string>> = {
  midnight: stackThemeToCssVars(STACK_COLOR_THEMES.midnight),
  ocean: stackThemeToCssVars(STACK_COLOR_THEMES.ocean),
  emerald: stackThemeToCssVars(STACK_COLOR_THEMES.emerald),
  violet: stackThemeToCssVars(STACK_COLOR_THEMES.violet),
  rose: stackThemeToCssVars(STACK_COLOR_THEMES.rose),
  amber: stackThemeToCssVars(STACK_COLOR_THEMES.amber),
};


function applyStackThemeToDocument(themeValue: unknown) {
  if (typeof document === "undefined") return;

  const theme = isStackColorTheme(themeValue) ? themeValue : "midnight";
  const vars = STACK_COLOR_THEME_CSS_VARS[theme];

  for (const [key, value] of Object.entries(vars)) {
    document.documentElement.style.setProperty(key, value);
  }

  document.documentElement.dataset.stackTheme = theme;
  document.documentElement.style.colorScheme = "dark";
}

const DEFAULT_SETTINGS: Required<
  Pick<
    StackSettings,
    | "soundEffects"
    | "soundVolume"
    | "ratingFormat"
    | "colorTheme"
    | "showRatingsToFriends"
    | "showNotesToFriends"
    | "showTagsToFriends"
    | "showProfileBioToFriends"
    | "compactMode"
    | "defaultBoardView"
    | "defaultAddStatus"
    | "libraryStyle"
    | "posterSize"
    | "surfaceStyle"
    | "cornerStyle"
    | "reduceMotion"
    | "showListRating"
    | "showListType"
    | "showListProgress"
    | "showListNotes"
    | "showListTags"
  >
> &
  Omit<
    StackSettings,
    | "soundEffects"
    | "soundVolume"
    | "ratingFormat"
    | "colorTheme"
    | "showRatingsToFriends"
    | "showNotesToFriends"
    | "showTagsToFriends"
    | "showProfileBioToFriends"
    | "compactMode"
    | "defaultBoardView"
    | "defaultAddStatus"
    | "libraryStyle"
    | "posterSize"
    | "surfaceStyle"
    | "cornerStyle"
    | "reduceMotion"
    | "showListRating"
    | "showListType"
    | "showListProgress"
    | "showListNotes"
    | "showListTags"
  > = {
  displayName: "",
  usernameTag: "",
  profileBio: "",
  soundEffects: false,
  soundVolume: 1,
  ratingFormat: "ten",
  colorTheme: "midnight",
  friendNicknames: {},
  showRatingsToFriends: true,
  showNotesToFriends: true,
  showTagsToFriends: true,
  showProfileBioToFriends: true,
  compactMode: false,
  defaultBoardView: "list",
  defaultAddStatus: "planned",
  libraryStyle: "poster",
  posterSize: "medium",
  surfaceStyle: "glass",
  cornerStyle: "rounded",
  bannerImageUrl: "",
  backgroundImageUrl: "",
  reduceMotion: false,
  showListRating: true,
  showListType: true,
  showListProgress: true,
  showListNotes: true,
  showListTags: true,
};

function uid() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `stack_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeSettings(raw: unknown): StackSettings {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
  const ratingFormat = ["ten", "five", "stars", "percent"].includes(obj.ratingFormat)
    ? (obj.ratingFormat as RatingFormat)
    : DEFAULT_SETTINGS.ratingFormat;
  const colorTheme = isStackColorTheme(obj.colorTheme)
    ? obj.colorTheme
    : loadLocalColorTheme();

  return {
    ...DEFAULT_SETTINGS,
    displayName: typeof obj.displayName === "string" ? obj.displayName : "",
    usernameTag: typeof obj.usernameTag === "string" ? obj.usernameTag : "",
    profileBio: typeof obj.profileBio === "string" ? obj.profileBio : "",
    soundEffects: typeof obj.soundEffects === "boolean" ? obj.soundEffects : DEFAULT_SETTINGS.soundEffects,
    soundVolume:
      typeof obj.soundVolume === "number" && Number.isFinite(obj.soundVolume)
        ? clamp(obj.soundVolume, 0.25, 3)
        : DEFAULT_SETTINGS.soundVolume,
    ratingFormat,
    colorTheme,
    showRatingsToFriends:
      typeof obj.showRatingsToFriends === "boolean" ? obj.showRatingsToFriends : DEFAULT_SETTINGS.showRatingsToFriends,
    showNotesToFriends:
      typeof obj.showNotesToFriends === "boolean" ? obj.showNotesToFriends : DEFAULT_SETTINGS.showNotesToFriends,
    showTagsToFriends:
      typeof obj.showTagsToFriends === "boolean" ? obj.showTagsToFriends : DEFAULT_SETTINGS.showTagsToFriends,
    showProfileBioToFriends:
      typeof obj.showProfileBioToFriends === "boolean"
        ? obj.showProfileBioToFriends
        : DEFAULT_SETTINGS.showProfileBioToFriends,
    compactMode: typeof obj.compactMode === "boolean" ? obj.compactMode : DEFAULT_SETTINGS.compactMode,
    startPage: typeof obj.startPage==="string"?obj.startPage:"/",
    defaultBoardView:
      obj.defaultBoardView === "list" || obj.defaultBoardView === "board"
        ? obj.defaultBoardView
        : DEFAULT_SETTINGS.defaultBoardView,
    defaultAddStatus: STATUSES.some((s) => s.id === obj.defaultAddStatus)
      ? (obj.defaultAddStatus as Status)
      : DEFAULT_SETTINGS.defaultAddStatus,
    libraryStyle: ["detailed", "poster", "classic"].includes(obj.libraryStyle)
      ? (obj.libraryStyle as StackLibraryStyle)
      : loadLocalLibraryStyle() ?? DEFAULT_SETTINGS.libraryStyle,
    posterSize: ["small", "medium", "large"].includes(obj.posterSize)
      ? (obj.posterSize as StackPosterSize)
      : DEFAULT_SETTINGS.posterSize,
    surfaceStyle: "glass",
    cornerStyle: obj.cornerStyle === "square" ? "square" : "rounded",
    bannerImageUrl: typeof obj.bannerImageUrl === "string" ? obj.bannerImageUrl : "",
    backgroundImageUrl: typeof obj.backgroundImageUrl === "string" ? obj.backgroundImageUrl : "",
    reduceMotion: false,
    showListRating: typeof obj.showListRating === "boolean" ? obj.showListRating : DEFAULT_SETTINGS.showListRating,
    showListType: typeof obj.showListType === "boolean" ? obj.showListType : DEFAULT_SETTINGS.showListType,
    showListProgress: typeof obj.showListProgress === "boolean" ? obj.showListProgress : DEFAULT_SETTINGS.showListProgress,
    showListNotes: typeof obj.showListNotes === "boolean" ? obj.showListNotes : DEFAULT_SETTINGS.showListNotes,
    showListTags: typeof obj.showListTags === "boolean" ? obj.showListTags : DEFAULT_SETTINGS.showListTags,
    friendNicknames:
      obj.friendNicknames && typeof obj.friendNicknames === "object" && !Array.isArray(obj.friendNicknames)
        ? (Object.fromEntries(
            Object.entries(obj.friendNicknames).filter(
              ([k, v]) => typeof k === "string" && typeof v === "string"
            )
          ) as Record<string, string>)
        : {},
  };
}

function formatRatingValue(rating: number | undefined, format: RatingFormat = "ten") {
  if (typeof rating !== "number" || !Number.isFinite(rating)) return "—";
  const r = clamp(rating, 0, 10);

  if (format === "five") return `${(r / 2).toFixed(1)} / 5`;
  if (format === "percent") return `${Math.round(r * 10)}%`;
  if (format === "stars") {
    const filled = Math.round(r / 2);
    return `${"★".repeat(filled)}${"☆".repeat(Math.max(0, 5 - filled))}`;
  }

  return `${r.toFixed(1)} / 10`;
}

function ratingFormatLabel(format: RatingFormat = "ten") {
  if (format === "five") return "5-point scale";
  if (format === "stars") return "Stars";
  if (format === "percent") return "Percent";
  return "10-point scale";
}

function sortMediaItems<T extends MediaItem>(list: T[], sortMode: SortMode): T[] {
  const out = list.slice();

  out.sort((a, b) => {
    if (sortMode === "title") return a.title.localeCompare(b.title);
    if (sortMode === "rating_high") return (b.rating ?? -1) - (a.rating ?? -1);
    if (sortMode === "rating_low") return (a.rating ?? 999) - (b.rating ?? 999);

    const createdRawA = timelineDateForItem(a);
    const createdRawB = timelineDateForItem(b);
    const createdParsedA = createdRawA ? new Date(createdRawA).getTime() : 0;
    const createdParsedB = createdRawB ? new Date(createdRawB).getTime() : 0;
    const createdA = Number.isFinite(createdParsedA) ? createdParsedA : 0;
    const createdB = Number.isFinite(createdParsedB) ? createdParsedB : 0;
    const updatedA = new Date((a.updatedAt ?? a.createdAt) as string).getTime();
    const updatedB = new Date((b.updatedAt ?? b.createdAt) as string).getTime();

    if (sortMode === "updated") return updatedB - updatedA;
    if (sortMode === "favorites") {
      const favDiff = Number(!!b.favorite) - Number(!!a.favorite);
      return favDiff || updatedB - updatedA;
    }

    return sortMode === "oldest" ? createdA - createdB : createdB - createdA;
  });

  return out;
}

type ProfilePrivacyOptions = {
  showRatings: boolean;
  showNotes: boolean;
  showTags: boolean;
};

type ListDisplayPreferences = {
  showRating: boolean;
  showType: boolean;
  showProgress: boolean;
  showNotes: boolean;
  showTags: boolean;
};

export const DEFAULT_LIST_DISPLAY: ListDisplayPreferences = {
  showRating: true,
  showType: true,
  showProgress: true,
  showNotes: true,
  showTags: true,
};

function profilePrivacyFromSettings(settings?: StackSettings): ProfilePrivacyOptions {
  return {
    showRatings: settings?.showRatingsToFriends !== false,
    showNotes: settings?.showNotesToFriends !== false,
    showTags: settings?.showTagsToFriends !== false,
  };
}

function computeVisibleProfileStats(items: MediaItem[]) {
  const total = items.length;
  const completed = items.filter((i) => i.status === "completed").length;
  const planned = items.filter((i) => i.status === "planned").length;
  const inProgress = items.filter((i) => i.status === "in_progress").length;
  const dropped = items.filter((i) => i.status === "dropped").length;
  const ratings = items
    .map((i) => i.rating)
    .filter((r): r is number => typeof r === "number" && Number.isFinite(r));
  const avgRating = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : undefined;

  const topGenre = topTags(items)[0];

  return {
    total,
    completed,
    planned,
    inProgress,
    dropped,
    avgRating,
    topGenre: topGenre?.[0] ?? "—",
    topGenreCount: topGenre?.[1] ?? 0,
  };
}

function safeDateLabel(value?: string) {
  if (!value) return "—";
  if (isUnknownFinishDate(value)) return UNKNOWN_FINISH_DATE;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return value;
  return parsed.toLocaleDateString();
}

function friendInitials(name: string) {
  const clean = String(name || "").trim();
  if (!clean) return "?";

  const parts = clean
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();

  return `${parts[0]?.[0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}`.toUpperCase();
}

function playStackSoundEffect(kind: "hover" | "click" = "click", volume = 1) {
  if (typeof window === "undefined") return;

  try {
    const AudioCtor = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtor) return;

    const ctx = new AudioCtor();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const safeVolume = clamp(Number.isFinite(volume) ? volume : 1, 0.25, 3);

    osc.type = "sine";
    osc.frequency.value = kind === "click" ? 620 : 430;
    gain.gain.value = (kind === "click" ? 0.075 : 0.03) * safeVolume;

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (kind === "click" ? 0.075 : 0.045));
    osc.stop(ctx.currentTime + (kind === "click" ? 0.08 : 0.05));

    window.setTimeout(() => {
      try {
        ctx.close();
      } catch {}
    }, 140);
  } catch {}
}

function omitKnownDataKeys(raw: unknown) {
  const obj =
    raw && typeof raw === "object" && raw !== null && !Array.isArray(raw)
      ? { ...(raw as Record<string, any>) }
      : {};
  delete obj.items;
  delete obj.settings;
  delete obj.feedback;
  return obj;
}

function terms(type?:MediaType){
 const reading=type==="book"||type==="manga";
 return {past:reading?"read":type==="game"?"played":"watched",again:reading?"Reread":type==="game"?"Replay":"Rewatch"};
}
function todayYMD() {
  return day(0);
}

function toGroupKey(mode: GroupMode, dateStr?: string) {
  if (!dateStr) return "Undated";
  if (mode === "day") return dateStr.slice(0, 10);
  if (mode === "month") return dateStr.slice(0, 7);
  if (mode === "year") return dateStr.slice(0, 4);
  return "All";
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function uniqTags(tags: string[]) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of tags) {
    const k = String(t || "").trim();
    if (!k) continue;
    const key = k.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(k);
  }
  return out;
}



function getMovieProgressDefaults(item: MediaItem) {
  const total =
    typeof item.progressTotalOverride === "number" ? item.progressTotalOverride : item.progressTotal;
  const cur =
    typeof item.progressCurOverride === "number" ? item.progressCurOverride : item.progressCur;

  if (item.type !== "movie") return { cur, total };

  const finalTotal = typeof total === "number" ? total : 1;
  const finalCur = typeof cur === "number" ? cur : item.status === "completed" ? 1 : 0;

  return { cur: finalCur, total: finalTotal };
}

function completeProgress(item: MediaItem): MediaItem {
  if (item.status !== "completed" || item.type === "game") return item;
  if (item.type === "movie") {
    return { ...item, progressCur: 1, progressTotal: 1,
      progressCurOverride: undefined, progressTotalOverride: undefined };
  }
  const total = item.progressTotalOverride ?? item.progressTotal;
  if (typeof total !== "number" || !Number.isFinite(total) || total <= 0) return item;
  const current = Math.max(total, item.progressCurOverride ?? item.progressCur ?? 0);
  return { ...item, progressCur: current,
    progressCurOverride: item.progressCurOverride == null ? undefined : current };
}

type ItemChange = Partial<MediaItem> & { progressStep?: 1 | -1 };

function catalogKey(i: MediaItem) {
  if (i.type === "tv" && i.tmdbId) return "tv:" + i.tmdbId;
  if ((i.type === "anime" || i.type === "manga") && i.anilistId) return i.type + ":" + i.anilistId;
  if (i.type === "book" && i.bookKey && /^\/works\/OL\d+W$/.test(i.bookKey)) return i.bookKey;
  return "";
}

async function lookupTotal(i: MediaItem) {
  if (i.type === "tv" && i.tmdbId) return (await tmdbDetails(i.tmdbId, "tv")).number_of_episodes;
  if (i.type === "book" && i.bookKey) {
    const response = await fetch("https://openlibrary.org/search.json?limit=1&fields=key,number_of_pages_median&q=" + encodeURIComponent("key:" + i.bookKey));
    if (!response.ok) return;
    const doc = (await response.json()).docs?.[0];
    return doc?.key === i.bookKey ? Number(doc.number_of_pages_median) : undefined;
  }
  if (i.anilistId) {
    const data = await anilistDetails(i.anilistId, i.type === "anime" ? "ANIME" : "MANGA");
    return i.type === "anime" ? data.episodes : data.chapters;
  }
}

function withCatalogTotal(i: MediaItem, totals: Map<string, number>) {
  if ((i.progressTotalOverride ?? i.progressTotal ?? 0) > 0) return i;
  const total = totals.get(catalogKey(i));
  return total ? { ...i, progressTotal: total, progressTotalOverride: undefined } : i;
}

function displayProgress(i: MediaItem, totals: Map<string, number>) {
  const item = withCatalogTotal(i, totals);
  return item.status === "completed" ? completeProgress(item) : item;
}

function progressLabel(item: MediaItem, cur?: number, total?: number) {
  if (total && total > 0) return (cur ?? 0) + " / " + total;
  if (item.status === "completed") return cur ? cur + " / ?" : "Total unknown";
  return cur == null ? "—" : String(cur);
}

/* ================= TMDB ================= */

/* ================= ANILIST GRAPHQL (for progress totals) ================= */

async function anilistDetails(
  id: number,
  type: "ANIME" | "MANGA"
): Promise<{
  releaseDate?:string;
  coverUrl?: string;
  genres?: string[];
  episodes?: number | null;
  duration?: number | null;
  chapters?: number | null;
  volumes?: number | null;
}> {
  const query = `
    query ($id: Int, $type: MediaType) {
      Media(id: $id, type: $type) {
        startDate { year month day }
        coverImage { extraLarge large medium }
        genres
        episodes
        duration
        chapters
        volumes
      }
    }
  `;
  const res = await fetch("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables: { id, type } }),
  });

  if (!res.ok) throw new Error(`AniList details failed (${res.status}).`);
  type AniListDetailsResponse = {
    data?: {
      Media?: {
        startDate?:{year:number;month:number;day:number};
        coverImage?: { extraLarge?: string; large?: string; medium?: string };
        genres?: string[];
        episodes?: number | null;
        duration?: number | null;
        chapters?: number | null;
        volumes?: number | null;
      };
    };
    errors?: Array<{ message: string }>;
  };

  const json: AniListDetailsResponse = await res.json();
  const m = json?.data?.Media;
  const coverUrl =
    m?.coverImage?.extraLarge || m?.coverImage?.large || m?.coverImage?.medium || undefined;
  const genres = Array.isArray(m?.genres) ? (m.genres as string[]) : undefined;

  return {
    releaseDate:m?.startDate?.year&&m.startDate.month&&m.startDate.day?[m.startDate.year,m.startDate.month,m.startDate.day].map(n=>String(n).padStart(2,"0")).join("-"):undefined,
    coverUrl,
    genres,
    episodes: typeof m?.episodes === "number" ? m.episodes : null,
    duration: typeof m?.duration === "number" ? m.duration : null,
    chapters: typeof m?.chapters === "number" ? m.chapters : null,
    volumes: typeof m?.volumes === "number" ? m.volumes : null,
  };
}

/* ================= RECOMMENDER HELPERS (TMDB) ================= */

function normTag(s: string) {
  return String(s || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/* ================= IMPORT HELPERS ================= */

function mergeImportText(...values: Array<string | undefined | null>) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const value = String(raw ?? "").trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out.join("\n");
}

function cleanImportSearchTitle(title: string) {
  return title
    .replace(/\s+[–—-]?\s*season\s+\d+\s*$/i, "")
    .replace(/\s+[–—-]?\s*s\d+\s*$/i, "")
    .replace(/\s+season\s+\d+\b/i, "")
    .trim();
}

function importCandidateDuplicate(candidate: StackImportCandidate, existingItems: MediaItem[]) {
  const exactTitle = normTitle(candidate.title);

  return existingItems.some((item) => {
    if (
      candidate.source !== "paste" &&
      candidate.externalId &&
      item.importSource === candidate.source &&
      item.importExternalId === candidate.externalId
    ) {
      return true;
    }

    if (candidate.source !== "paste") {
      if (candidate.tmdbId && item.tmdbId === candidate.tmdbId) return true;
      if (candidate.anilistId && item.anilistId === candidate.anilistId) return true;
      if (candidate.igdbId && item.igdbId === candidate.igdbId) return true;
    }

    return item.type === candidate.type && normTitle(item.title) === exactTitle;
  });
}

async function matchImportWithTmdb(
  candidate: StackImportCandidate,
  tmdbType: "movie" | "tv"
): Promise<StackImportCandidate> {
  const query = cleanImportSearchTitle(candidate.title) || candidate.title;
  const search = await tmdbSearch(query, tmdbType);
  const results = (search.results ?? []).filter((row) => row && row.id);
  if (!results.length) {
    return {
      ...candidate,
      warnings: uniqTags([...(candidate.warnings ?? []), `No TMDB ${tmdbType} match found.`]),
      matchConfidence: 0,
      matchLabel: "No TMDB match",
    };
  }

  const scored = results.map((row) => {
    const title = String(row.title || row.name || "").trim();
    const date = tmdbType === "movie" ? row.release_date : row.first_air_date;
    const resultYear = date ? Number(String(date).slice(0, 4)) : undefined;
    let score = similarityScore(query, title);
    if (candidate.year && resultYear === candidate.year) score = Math.min(1, score + 0.08);
    return { row, title, score, resultYear };
  });
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];

  if (!best || best.score < 0.48) {
    return {
      ...candidate,
      warnings: uniqTags([...(candidate.warnings ?? []), `Low-confidence TMDB match for “${candidate.title}”. Review before importing.`]),
      matchConfidence: best?.score ?? 0,
      matchLabel: best ? `Possible: ${best.title}` : "No TMDB match",
    };
  }

  const details = await tmdbDetails(best.row.id, tmdbType);
  const posterPath = (best.row as any).poster_path;
  const posterUrl = posterPath
    ? `https://image.tmdb.org/t/p/w500${posterPath}`
    : candidate.posterUrl;
  const tags = uniqTags([...(candidate.tags ?? []), ...((details.genres ?? []).map((genre) => genre.name))]);
  const progressTotal =
    tmdbType === "movie"
      ? 1
      : typeof details.number_of_episodes === "number" && details.number_of_episodes > 0
      ? details.number_of_episodes
      : candidate.progressTotal;
  const progressCur =
    candidate.status === "completed" && progressTotal
      ? progressTotal
      : candidate.progressCur;

  return {
    ...candidate,
    type: tmdbType,
    typeHint: "exact",
    tmdbId: best.row.id,
    tmdbType,
    posterUrl,
    tags,
    runtime:
      tmdbType === "movie" && typeof details.runtime === "number"
        ? details.runtime
        : details.episode_run_time?.[0] ?? candidate.runtime,
    progressTotal,
    progressCur,
    matchConfidence: best.score,
    matchLabel: `TMDB: ${best.title}${best.resultYear ? ` (${best.resultYear})` : ""}`,
  };
}

type AniListImportExactResult = {
  id: number;
  title: string;
  coverUrl?: string;
  genres?: string[];
  episodes?: number | null;
  duration?: number | null;
  chapters?: number | null;
  volumes?: number | null;
};

function applyExactAniListImportMatch(
  candidate: StackImportCandidate,
  exact: AniListImportExactResult,
  anilistType: "ANIME" | "MANGA"
): StackImportCandidate {
  const progressTotal =
    anilistType === "ANIME"
      ? exact.episodes ?? candidate.progressTotal
      : exact.chapters ?? candidate.progressTotal;

  return {
    ...candidate,
    type: anilistType === "ANIME" ? "anime" : "manga",
    typeHint: "exact",
    anilistId: exact.id,
    anilistType,
    posterUrl: exact.coverUrl || candidate.posterUrl,
    tags: uniqTags([...(candidate.tags ?? []), ...(exact.genres ?? [])]),
    runtime:
      anilistType === "ANIME" && exact.duration
        ? exact.duration
        : candidate.runtime,
    progressTotal: progressTotal ?? undefined,
    progressCur:
      candidate.status === "completed" && progressTotal
        ? progressTotal
        : candidate.progressCur,
    matchConfidence: 1,
    matchLabel: `AniList exact MAL ID: ${exact.title || candidate.title}`,
  };
}

async function anilistImportMatchByMalId(
  malId: number,
  anilistType: "ANIME" | "MANGA"
): Promise<AniListImportExactResult | null> {
  // Use Stack's server route for MAL-ID resolution. This avoids browser/CORS
  // differences and keeps MAL artwork lookup on the same reliable server-side
  // path as the rest of Stack's provider integrations.
  const res = await fetch(
    `/api/anilist/by-mal-id?malId=${encodeURIComponent(String(malId))}&type=${encodeURIComponent(anilistType)}`,
    { method: "GET", cache: "no-store" }
  );
  if (!res.ok) return null;
  const json = (await res.json()) as {
    result?: {
      id: number;
      title: string;
      coverUrl?: string;
      genres?: string[];
      episodes?: number | null;
      duration?: number | null;
      chapters?: number | null;
    } | null;
  };
  return json.result?.id ? json.result : null;
}

type AniListMalBatchResponse = {
  results?: Array<{
    key: string;
    malId: number;
    type: "ANIME" | "MANGA";
    result?: AniListImportExactResult | null;
  }>;
  error?: string;
};

async function enrichMalCandidatesByExactId(
  candidates: StackImportCandidate[]
): Promise<StackImportCandidate[]> {
  const entries = candidates.flatMap((candidate) => {
    if (candidate.source !== "myanimelist" || !candidate.externalId) return [];
    const malId = Number(candidate.externalId.split(":").at(-1));
    if (!Number.isFinite(malId) || malId <= 0) return [];
    const type: "ANIME" | "MANGA" = candidate.type === "manga" ? "MANGA" : "ANIME";
    return [{ key: candidate.id, malId, type }];
  });

  if (!entries.length) return candidates;

  // Vercel invocations are short and provider rate limits are strict.
  // Keep each request small, paced, and retry transient rate limits.
  const allRows: NonNullable<AniListMalBatchResponse["results"]> = [];
  const MAL_BATCH_SIZE = 40;
  const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  for (let start = 0; start < entries.length; start += MAL_BATCH_SIZE) {
    if (start > 0) await pause(2200);
    const batch = entries.slice(start, start + MAL_BATCH_SIZE);
    let succeeded = false;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const res = await fetch("/api/anilist/by-mal-id", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: batch }),
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as AniListMalBatchResponse;
      if (res.ok) {
        allRows.push(...(json.results ?? []));
        succeeded = true;
        break;
      }
      const waitSeconds = Number(res.headers.get("retry-after") ?? "0");
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await pause(Math.max(2500 * (attempt + 1), Number.isFinite(waitSeconds) ? waitSeconds * 1000 : 0));
        continue;
      }
      throw new Error(json.error || `MAL artwork lookup failed (${res.status}). Nothing was imported.`);
    }
    if (!succeeded) throw new Error("MAL artwork matching could not finish. No library changes were made.");
  }

  const byKey = new Map(
    allRows.filter((row) => row.result?.id).map((row) => [row.key, row] as const)
  );

  return candidates.map((candidate) => {
    const row = byKey.get(candidate.id);
    if (!row?.result) return candidate;
    return applyExactAniListImportMatch(candidate, row.result, row.type);
  });
}

async function matchImportWithAniList(
  candidate: StackImportCandidate,
  anilistType: "ANIME" | "MANGA"
): Promise<StackImportCandidate> {
  const query = cleanImportSearchTitle(candidate.title) || candidate.title;

  if (candidate.source === "myanimelist" && candidate.externalId) {
    const malId = Number(candidate.externalId.split(":").at(-1));
    if (Number.isFinite(malId) && malId > 0) {
      const exact = await anilistImportMatchByMalId(malId, anilistType);
      if (exact) {
        return applyExactAniListImportMatch(candidate, exact, anilistType);
      }
    }
  }
  const res = await fetch(
    `/api/anilist/search?q=${encodeURIComponent(query)}&limit=8&type=${anilistType}`,
    { method: "GET" }
  );
  const json = (await res.json()) as AnilistSearchResponse;
  if (!res.ok) throw new Error(json.error || "AniList search failed.");

  const results = json.results ?? [];
  if (!results.length) {
    return {
      ...candidate,
      warnings: uniqTags([...(candidate.warnings ?? []), `No AniList ${anilistType.toLowerCase()} match found.`]),
      matchConfidence: 0,
      matchLabel: "No AniList match",
    };
  }

  const scored = results
    .map((row) => ({ row, score: similarityScore(query, row.title) }))
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best || best.score < 0.48) {
    return {
      ...candidate,
      warnings: uniqTags([...(candidate.warnings ?? []), `Low-confidence AniList match for “${candidate.title}”. Review before importing.`]),
      matchConfidence: best?.score ?? 0,
      matchLabel: best ? `Possible: ${best.row.title}` : "No AniList match",
    };
  }

  const details = await anilistDetails(best.row.id, anilistType);
  const progressTotal =
    anilistType === "ANIME"
      ? details.episodes ?? candidate.progressTotal
      : details.chapters ?? candidate.progressTotal;
  const progressCur =
    candidate.status === "completed" && progressTotal
      ? progressTotal
      : candidate.progressCur;

  return {
    ...candidate,
    type: anilistType === "ANIME" ? "anime" : "manga",
    typeHint: "exact",
    anilistId: best.row.id,
    anilistType,
    posterUrl: best.row.coverUrl || details.coverUrl || candidate.posterUrl,
    tags: uniqTags([...(candidate.tags ?? []), ...(best.row.genres ?? []), ...(details.genres ?? [])]),
    runtime:
      anilistType === "ANIME" && details.duration
        ? details.duration
        : candidate.runtime,
    progressTotal: progressTotal ?? undefined,
    progressCur,
    matchConfidence: best.score,
    matchLabel: `AniList: ${best.row.title}`,
  };
}

async function matchImportWithOpenLibrary(candidate: StackImportCandidate): Promise<StackImportCandidate> {
  const query = cleanImportSearchTitle(candidate.title) || candidate.title;
  const url =
    `https://openlibrary.org/search.json?title=${encodeURIComponent(query)}` +
    `&limit=8&fields=key,title,author_name,first_publish_year,cover_i`;
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) throw new Error("Open Library search failed.");
  const json = (await res.json()) as any;
  const results = Array.isArray(json?.docs) ? json.docs : [];
  if (!results.length) {
    return {
      ...candidate,
      type: "book",
      typeHint: "exact",
      warnings: uniqTags([...(candidate.warnings ?? []), "No Open Library book match found."]),
      matchConfidence: 0,
      matchLabel: "No Open Library match",
    };
  }

  const scored = results
    .map((row: any) => {
      const title = String(row?.title || "").trim();
      const resultYear = typeof row?.first_publish_year === "number" ? row.first_publish_year : undefined;
      let score = similarityScore(query, title);
      if (candidate.year && resultYear === candidate.year) score = Math.min(1, score + 0.08);
      return { row, title, score, resultYear };
    })
    .filter((entry: any) => entry.title)
    .sort((a: any, b: any) => b.score - a.score);

  const best = scored[0];
  if (!best || best.score < 0.58) {
    return {
      ...candidate,
      type: "book",
      typeHint: "exact",
      warnings: uniqTags([...(candidate.warnings ?? []), `Low-confidence Open Library match for “${candidate.title}”. Review before importing.`]),
      matchConfidence: best?.score ?? 0,
      matchLabel: best ? `Possible book: ${best.title}` : "No Open Library match",
    };
  }

  const coverId = Number(best.row?.cover_i);
  const posterUrl = Number.isFinite(coverId) && coverId > 0
    ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg?default=false`
    : candidate.posterUrl;
  const authors = Array.isArray(best.row?.author_name)
    ? best.row.author_name.map((name: unknown) => String(name).trim()).filter(Boolean).slice(0, 3)
    : [];

  return {
    ...candidate,
    type: "book",
    typeHint: "exact",
    posterUrl,
    notes: mergeImportText(
      candidate.notes,
      authors.length ? `Author${authors.length === 1 ? "" : "s"}: ${authors.join(", ")}` : undefined
    ),
    matchConfidence: best.score,
    matchLabel: `Open Library: ${best.title}${best.resultYear ? ` (${best.resultYear})` : ""}`,
  };
}

async function matchImportWithIgdb(candidate: StackImportCandidate): Promise<StackImportCandidate> {
  const query = cleanImportSearchTitle(candidate.title) || candidate.title;
  const res = await fetch(`/api/igdb/search?q=${encodeURIComponent(query)}&limit=8`, {
    method: "GET",
  });
  const json = (await res.json()) as IgdbSearchResponse;
  if (!res.ok) throw new Error(json.error || "IGDB search failed.");
  const results = json.results ?? [];
  if (!results.length) {
    return {
      ...candidate,
      warnings: uniqTags([...(candidate.warnings ?? []), "No IGDB match found."]),
      matchConfidence: 0,
      matchLabel: "No IGDB match",
    };
  }
  const scored = results
    .map((row) => ({ row, score: similarityScore(query, row.name) }))
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best || best.score < 0.48) {
    return {
      ...candidate,
      warnings: uniqTags([...(candidate.warnings ?? []), `Low-confidence IGDB match for “${candidate.title}”. Review before importing.`]),
      matchConfidence: best?.score ?? 0,
      matchLabel: best ? `Possible: ${best.row.name}` : "No IGDB match",
    };
  }
  return {
    ...candidate,
    type: "game",
    typeHint: "exact",
    igdbId: best.row.id,
    posterUrl: best.row.coverUrl || candidate.posterUrl,
    tags: uniqTags([...(candidate.tags ?? []), ...(best.row.genres ?? [])]),
    matchConfidence: best.score,
    matchLabel: `IGDB: ${best.row.name}`,
  };
}

async function matchImportCandidateMetadata(candidate: StackImportCandidate) {
  try {
    if (candidate.typeHint === "tv_or_anime") {
      const [tvResult, animeResult] = await Promise.allSettled([
        matchImportWithTmdb(candidate, "tv"),
        matchImportWithAniList(candidate, "ANIME"),
      ]);
      const tv = tvResult.status === "fulfilled" ? tvResult.value : null;
      const anime = animeResult.status === "fulfilled" ? animeResult.value : null;
      const tvScore = tv?.matchConfidence ?? 0;
      const animeScore = anime?.matchConfidence ?? 0;
      if (animeScore > tvScore + 0.03) return anime!;
      if (tv) return tv;
      if (anime) return anime;
      return { ...candidate, warnings: uniqTags([...(candidate.warnings ?? []), "Could not match this TV/anime title."]) };
    }

    if (candidate.typeHint === "manga_or_book") {
      const manga = await matchImportWithAniList(candidate, "MANGA");
      if ((manga.matchConfidence ?? 0) >= 0.86 && manga.anilistId) return manga;
      const book = await matchImportWithOpenLibrary({
        ...candidate,
        type: "book",
        typeHint: "exact",
      });
      return {
        ...book,
        warnings: uniqTags([
          ...(book.warnings ?? []),
          "No confident manga match; treated as a Book and checked against Open Library.",
        ]),
      };
    }

    if (candidate.type === "movie") return matchImportWithTmdb(candidate, "movie");
    if (candidate.type === "tv") return matchImportWithTmdb(candidate, "tv");
    if (candidate.type === "anime") return matchImportWithAniList(candidate, "ANIME");
    if (candidate.type === "manga") return matchImportWithAniList(candidate, "MANGA");
    if (candidate.type === "book") return matchImportWithOpenLibrary(candidate);
    if (candidate.type === "game") return matchImportWithIgdb(candidate);

    return {
      ...candidate,
      matchConfidence: 1,
      matchLabel: "No metadata provider needed",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Metadata match failed.";
    return {
      ...candidate,
      warnings: uniqTags([...(candidate.warnings ?? []), message]),
      matchLabel: "Match error",
    };
  }
}

async function mapImportWithConcurrency<T, R>(
  input: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
  onProgress?: (done: number, total: number) => void
) {
  const results = new Array<R>(input.length);
  let nextIndex = 0;
  let done = 0;

  async function runWorker() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= input.length) return;
      results[index] = await worker(input[index], index);
      done += 1;
      onProgress?.(done, input.length);
    }
  }

  const workers = Array.from({ length: Math.max(1, Math.min(limit, input.length)) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

/* ================= APP ================= */

  const routes: Record<string, StackView> = {
    "/":"all", "/completed":"completed", "/in-progress":"in_progress",
    "/planned":"planned", "/dropped":"dropped", "/add":"add", "/stats":"stats",
    "/friends":"friends", "/discover":"discover", "/feed":"feed",
    "/feedback":"feedback", "/settings":"settings"
  };

function cleanSubject(value:string){
  return value.trim().replace(/,\s*fiction$/i,"").replace(/^nyt:.*$/i,"");
}
function displayTags(tags:string[]){
  return uniqTags(tags.map(cleanSubject).filter(Boolean));
}
export default function StackApp({ view: initialView = "all" }: { view?: StackView }) {
  const pathname = usePathname();
  const view = routes[pathname ?? ""] ?? initialView;
  const [syncFailed, setSyncFailed] = useState(false);
  const [listsOpen,showLists]=useState(false);
  useEffect(() => { showLists(false); setMobileFiltersOpen(false); }, [view]);
  const [visited,visit]=useState<string[]>([]);
  const [section,setSection]=useState("For you"),[statsSection,setStatsSection]=useState("Overview");
  useEffect(()=>{if(view==="discover")visit(old=>old.includes(section)?old:[...old,section])},[section,view]);
  const [minScore,setMinScore]=useState(""),[maxScore,setMaxScore]=useState(""),[yearFilter,setYearFilter]=useState("");
  const [statsMonth, setStatsMonth] = useState<string>("all");
  const [items, setItems] = useState<MediaItem[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  useEffect(()=>{visit([]);positions.current.clear();setUpdateReady(false)},[userId]);
  const [authEmail, setAuthEmail] = useState<string>("");
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [hasSessionDisplayCache, setHasSessionDisplayCache] = useState(false);
  const loadedUserIdRef = useRef<string | null>(null);
  const activeAuthUserRef = useRef<string | null>(null);
  const confirmedUserIdRef = useRef<string | null>(null);
  const versionRef = useRef<{user:string; stamp:string} | null>(null);
  const lastPersistedFingerprintRef = useRef<string>("");
  const loadGenerationRef = useRef(0);
  const cloudDirtyRef = useRef(false);
  const currentDraftFingerprintRef = useRef("");
  const savePendingCountRef = useRef(0);
  const persistQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [pendingAuthUser, setPendingAuthUser] = useState<{
    id: string;
    email: string;
    reason: "first-confirmation" | "account-changed";
  } | null>(null);
  const [settings, setSettings] = useState<StackSettings>(() => ({
    ...DEFAULT_SETTINGS,
    colorTheme: "midnight",
  }));
  const [displayPreferencesReady, setDisplayPreferencesReady] = useState(false);

  const [feedbackEntries, setFeedbackEntries] = useState<FeedbackEntry[]>([]);
  const [cloudExtraData, setCloudExtraData] = useState<Record<string, any>>({});

  const [kindFilter,setKindFilter] = useState<string[]>([]);
  const [notice,notify]=useState("");
  useEffect(()=>{if(notice){const t=setTimeout(()=>notify(""),3800);return ()=>clearTimeout(t)}},[notice]);
  const formatButtons=<div className="stack-formats ui-options flex flex-wrap" role="group" aria-label="Media format">
    {["all",...Object.keys(TYPE_LABEL)].map(kind=><button type="button" key={kind} onClick={()=>setKindFilter(old=>kind==="all"?[]:old.includes(kind)?old.filter(k=>k!==kind):[...old,kind])} aria-pressed={kind==="all"?!kindFilter.length:kindFilter.includes(kind)}>{kind==="all"?"All formats":TYPE_LABEL[kind as MediaType]}</button>)}
  </div>;
  const [feedScope,setFeedScope] = useState("Everyone");
  const [query, setQuery] = useState("");
  const groupMode: GroupMode = "none";
  const [sortMode, setSortMode] = useState<SortMode>("newest");
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [friendProfileMobileTab, setFriendProfileMobileTab] = useState<"profile" | "library" | "stats">("profile");
  const [boardView, setBoardView] = useState<boolean>(false);
  const [ownFriendPreviewOpen, setOwnFriendPreviewOpen] = useState(false);
  const [adminFeedbackFilter, setAdminFeedbackFilter] = useState<
    "all" | "suggestion" | "problem" | "new" | "reviewed" | "done"
  >("all");
  const [adminHideDone, setAdminHideDone] = useState(true);
  const [settingsTab, setSettingsTab] = useState<"menu" | "motion" | "profile" | "appearance" | "privacy" | "behavior" | "import" | "admin">("menu");
  const [adminOverview, setAdminOverview] = useState<AdminOverviewResponse | null>(null);
  const [adminOverviewStatus, setAdminOverviewStatus] = useState("");
  const [adminMemberQuery, setAdminMemberQuery] = useState("");
  const [selectedAdminMemberId, setSelectedAdminMemberId] = useState<string | null>(null);

  const [importPasteText, setImportPasteText] = useState("");
  const [importDefaultYear, setImportDefaultYear] = useState(new Date().getFullYear());
  const [importCandidates, setImportCandidates] = useState<StackImportCandidate[]>([]);
  const [importStatus, setImportStatus] = useState("");
  const [importMatching, setImportMatching] = useState(false);
  const [malArtworkRepairing, setMalArtworkRepairing] = useState(false);
  const [pendingStackBackup, setPendingStackBackup] = useState<PendingStackBackup | null>(null);

  useLayoutEffect(() => {
    const activeUid = loadLocalActiveUserId();
    const savedTheme = loadLocalColorTheme(activeUid);
    const savedBackground = loadLocalBackgroundImage(activeUid);
    const savedBanner = loadLocalBannerImage(activeUid);
    const savedLibraryStyle = loadLocalLibraryStyle(activeUid);
    const savedCornerStyle = loadLocalCornerStyle(activeUid);
    if (savedCornerStyle) document.documentElement.dataset.stackCornerStyle = savedCornerStyle;

    // Only restore preferences belonging to the last verified Stack user.
    // No media/library data is loaded until Supabase auth is verified below.
    applyStackThemeToDocument(savedTheme);
    applyStackBackgroundToDocument(savedBackground);
    applyStackBannerToDocument(savedBanner);

    let hasSavedBoardPreference = false;
    try {
      const raw = activeUid
        ? localStorage.getItem(scopedLocalKey(LOCAL_BOARD_VIEW_KEY, activeUid))
        : null;
      if (raw !== null) {
        hasSavedBoardPreference = true;
        setBoardView(raw === "1" || raw === "true");
      } else if (typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches) {
        setBoardView(false);
      }
    } catch {}

    setSettings((prev) => ({
      ...prev,
      colorTheme: savedTheme,
      backgroundImageUrl: savedBackground || "",
      bannerImageUrl: savedBanner || "",
      libraryStyle: savedLibraryStyle ?? prev.libraryStyle,
      cornerStyle: savedCornerStyle ?? prev.cornerStyle,
    }));

    if (savedLibraryStyle || hasSavedBoardPreference) {
      setDisplayPreferencesReady(true);
    }
  }, []);

  useEffect(() => {
    if (!userId || loadedUserId !== userId) return;
    try {
      const raw = localStorage.getItem(scopedLocalKey(LOCAL_BOARD_VIEW_KEY, userId));
      if (raw !== null) return;
      setBoardView((settings.defaultBoardView ?? DEFAULT_SETTINGS.defaultBoardView) === "board");
    } catch {}
  }, [settings.defaultBoardView, userId, loadedUserId]);

  const [autofillStatus, setAutofillStatus] = useState("");
  const autoAutofill = true;
  const autofillTimer = useRef<number | null>(null);
  const lastAutofillKey = useRef<string>("");

  const [cloudLoaded, setCloudLoaded] = useState(false);
  const launched=useRef("");
  const [initialPoster,preferPoster]=useState(true);
  useEffect(()=>{if(!userId||userId!==loadedUserId)return;
    try{preferPoster(localStorage.getItem("style-chosen:"+userId)!=="yes")}catch{}
  },[userId,loadedUserId]);
  useEffect(()=>{
    if(!userId||loadedUserId!==userId||!cloudLoaded||launched.current===userId)return;
    launched.current=userId;
    try{if(!localStorage.getItem("poster-start:"+userId)){setBoardView(false);localStorage.setItem("poster-start:"+userId,"yes")}}catch{}
    const target=settings.startPage;
    if(location.pathname==="/"&&target&&target!=="/"&&Object.hasOwn(routes,target))window.history.replaceState(null,"",target);
  },[userId,loadedUserId,cloudLoaded,settings.startPage]);
  const [saveStatus, setSaveStatus] = useState("");

  const importDuplicateIds = useMemo(() => {
    return new Set(
      importCandidates
        .filter((candidate) => importCandidateDuplicate(candidate, items))
        .map((candidate) => candidate.id)
    );
  }, [importCandidates, items]);

  const repairableMalArtworkCount = useMemo(
    () =>
      items.filter(
        (item) =>
          (item.type === "anime" || item.type === "manga") &&
          !item.posterUrl &&
          !item.posterOverrideUrl &&
          (item.importSource === "myanimelist" ||
            /^\s*(anime|manga):\d+\s*$/i.test(String(item.importExternalId || "")))
      ).length,
    [items]
  );

  const appendImportCandidates = useCallback((next: StackImportCandidate[]) => {
    setImportCandidates((prev) => {
      const seen = new Set(
        prev.map((candidate) =>
          `${candidate.source}:${candidate.externalId || `${candidate.type}:${normTitle(candidate.title)}`}`
        )
      );
      const additions = next.filter((candidate) => {
        const key = `${candidate.source}:${candidate.externalId || `${candidate.type}:${normTitle(candidate.title)}`}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return [...prev, ...additions];
    });
  }, []);

  const enrichAndAppendImportCandidates = useCallback(
    async (parsed: StackImportCandidate[], label: string) => {
      const matchTargets = parsed.filter(
        (candidate) => candidate.selected && !importCandidateDuplicate(candidate, items)
      );

      if (!matchTargets.length) {
        appendImportCandidates(parsed);
        setImportStatus(
          `Loaded ${parsed.length} ${label}. Existing matches are marked as skipped.`
        );
        return;
      }

      setImportMatching(true);
      setImportStatus(`Finding posters & metadata 0 / ${matchTargets.length}…`);
      try {
        const matched = await mapImportWithConcurrency(
          matchTargets,
          3,
          async (candidate) => matchImportCandidateMetadata(candidate),
          (done, total) => setImportStatus(`Finding posters & metadata ${done} / ${total}…`)
        );
        const byId = new Map(matched.map((candidate) => [candidate.id, candidate]));
        const enriched = parsed.map((candidate) => byId.get(candidate.id) ?? candidate);
        appendImportCandidates(enriched);
        const withArtwork = enriched.filter((candidate) => !!candidate.posterUrl).length;
        setImportStatus(
          `Loaded ${parsed.length} ${label}; found artwork for ${withArtwork}. Review any low-confidence matches before importing.`
        );
      } catch (error) {
        appendImportCandidates(parsed);
        setImportStatus(
          `${error instanceof Error ? error.message : "Automatic metadata matching failed."} The entries are still in preview; you can retry posters & metadata.`
        );
      } finally {
        setImportMatching(false);
      }
    },
    [appendImportCandidates, items]
  );

  const parseSmartImportText = useCallback(async () => {
    const text = importPasteText.trim();
    if (!text) {
      setImportStatus("Paste a list first.");
      return;
    }
    try {
      const { parseSmartPaste } = await import("@/lib/stackImporters");
      const parsed = parseSmartPaste(text, importDefaultYear);
      if (!parsed.length) {
        setImportStatus(
          "No month/category entries were found. Use headings such as January, Movies, TV Shows/Anime, Manga/Books, and Games played."
        );
        return;
      }
      await enrichAndAppendImportCandidates(parsed, "pasted entries");
    } catch (error) {
      setImportStatus(error instanceof Error ? error.message : "Could not parse the pasted list.");
    }
  }, [enrichAndAppendImportCandidates, importDefaultYear, importPasteText]);

  const handleMalImportFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      setImportStatus("Reading MyAnimeList export…");
      try {
        const { parseMyAnimeListXml,readMyAnimeListFile } = await import("@/lib/stackImporters");
      const parsed: StackImportCandidate[] = [];
        for (const file of files) {
          const xml = await readMyAnimeListFile(file);
          parsed.push(...parseMyAnimeListXml(xml));
        }

        const matchTargets = parsed.filter(
          (candidate) => candidate.selected && !importCandidateDuplicate(candidate, items)
        );

        if (!matchTargets.length) {
          appendImportCandidates(parsed);
          setImportStatus(
            `Loaded ${parsed.length} MyAnimeList entries. Existing matches are marked as skipped.`
          );
          return;
        }

        setImportMatching(true);
        setImportStatus(`Finding MAL covers & metadata for ${matchTargets.length} entries…`);

        const exactMatched = await enrichMalCandidatesByExactId(matchTargets);
        const exactById = new Map(exactMatched.map((candidate) => [candidate.id, candidate]));
        let enriched = parsed.map((candidate) => exactById.get(candidate.id) ?? candidate);

        // Only fall back to title search for the uncommon MAL rows whose exact-ID lookup
        // returned no cover. This keeps large MAL imports well below AniList rate limits.
        const unresolved = enriched.filter(
          (candidate) =>
            candidate.selected &&
            candidate.source === "myanimelist" &&
            !candidate.posterUrl &&
            !importCandidateDuplicate(candidate, items)
        );

        if (unresolved.length) {
          setImportStatus(
            `Exact MAL matching finished. Retrying ${unresolved.length} missing cover${unresolved.length === 1 ? "" : "s"} by title…`
          );
          const fallbackMatched = await mapImportWithConcurrency(
            unresolved,
            1,
            async (candidate, index) => {
              if (index > 0) await new Promise<void>((resolve) => setTimeout(resolve, 1200));
              return matchImportCandidateMetadata(candidate);
            }
          );
          const fallbackById = new Map(
            fallbackMatched.map((candidate) => [candidate.id, candidate])
          );
          enriched = enriched.map((candidate) => fallbackById.get(candidate.id) ?? candidate);
        }

        appendImportCandidates(enriched);
        const withArtwork = enriched.filter(
          (candidate) => candidate.source === "myanimelist" && !!candidate.posterUrl
        ).length;
        const missingArtwork = enriched.filter(
          (candidate) =>
            candidate.source === "myanimelist" &&
            candidate.selected &&
            !candidate.posterUrl &&
            !importCandidateDuplicate(candidate, items)
        ).length;

        setImportStatus(
          `Loaded ${parsed.length} MyAnimeList entries; found cover artwork for ${withArtwork}.${
            missingArtwork
              ? ` ${missingArtwork} new MAL entr${missingArtwork === 1 ? "y is" : "ies are"} still missing artwork and will be blocked from import until repaired or deselected.`
              : " All new MAL entries have artwork."
          }`
        );
      } catch (error) {
        setImportStatus(
          `${error instanceof Error ? error.message : "Could not enrich the MyAnimeList export."} No library data was changed.`
        );
      } finally {
        setImportMatching(false);
      }
    },
    [appendImportCandidates, items]
  );

  const repairMissingMalArtwork = useCallback(async () => {
    const confirmedId = confirmedUserIdRef.current;
    if (!userId || !cloudLoaded || loadedUserId !== userId || confirmedId !== userId) {
      setImportStatus("MAL artwork repair is locked until this exact Stack account finishes secure cloud verification.");
      return;
    }

    const targets = items.filter(
      (item) =>
        (item.type === "anime" || item.type === "manga") &&
        !item.posterUrl &&
        !item.posterOverrideUrl &&
        (item.importSource === "myanimelist" ||
          /^\s*(anime|manga):\d+\s*$/i.test(String(item.importExternalId || "")))
    );

    if (!targets.length) {
      setImportStatus("No imported MAL entries are missing cover artwork.");
      return;
    }

    setMalArtworkRepairing(true);
    setImportStatus(`Repairing MAL artwork for ${targets.length} entr${targets.length === 1 ? "y" : "ies"}…`);

    try {
      const repairCandidates: StackImportCandidate[] = targets.map((item) => ({
        id: item.id,
        source: "myanimelist",
        sourceLabel: "MyAnimeList repair",
        externalId: item.importExternalId,
        title: item.title,
        type: item.type === "manga" ? "manga" : "anime",
        typeHint: "exact",
        status: item.status,
        rating: item.rating,
        dateFinished: isKnownFinishDate(item.dateFinished) ? item.dateFinished : undefined,
        notes: item.notes,
        tags: item.tags,
        rewatchCount: item.rewatchCount,
        progressCur: item.progressCur,
        progressTotal: item.progressTotal,
        selected: true,
      }));

      let repairedCandidates = await enrichMalCandidatesByExactId(repairCandidates);
      const unresolved = repairedCandidates.filter((candidate) => !candidate.posterUrl);

      if (unresolved.length) {
        setImportStatus(
          `Exact MAL repair found most entries. Retrying ${unresolved.length} by title…`
        );
        const fallback = await mapImportWithConcurrency(
          unresolved,
          1,
          async (candidate, index) => {
            if (index > 0) await new Promise<void>((resolve) => setTimeout(resolve, 1200));
            return matchImportCandidateMetadata(candidate);
          }
        );
        const fallbackById = new Map(fallback.map((candidate) => [candidate.id, candidate]));
        repairedCandidates = repairedCandidates.map(
          (candidate) => fallbackById.get(candidate.id) ?? candidate
        );
      }

      const byId = new Map(repairedCandidates.map((candidate) => [candidate.id, candidate]));
      const repairedCount = repairedCandidates.filter((candidate) => !!candidate.posterUrl).length;

      setItems((prev) =>
        prev.map((item) => {
          const candidate = byId.get(item.id);
          if (!candidate?.posterUrl) return item;
          return {
            ...item,
            posterUrl: candidate.posterUrl,
            anilistId: candidate.anilistId ?? item.anilistId,
            anilistType: candidate.anilistType ?? item.anilistType,
            tags: uniqTags([...(item.tags ?? []), ...(candidate.tags ?? [])]),
            runtime: item.runtime ?? candidate.runtime,
            runtimeUnit: item.runtime == null && item.type === "anime" && candidate.runtime
              ? "episode" as const : item.runtimeUnit,
            progressTotal: item.progressTotal ?? candidate.progressTotal,
          };
        })
      );

      setImportStatus(
        `Repaired cover artwork for ${repairedCount} of ${targets.length} imported MAL entr${targets.length === 1 ? "y" : "ies"}.${
          repairedCount < targets.length
            ? ` ${targets.length - repairedCount} still could not be matched and were left unchanged.`
            : " The repaired items will persist through Stack's normal verified save."
        }`
      );
    } catch (error) {
      setImportStatus(
        `${error instanceof Error ? error.message : "MAL artwork repair failed."} Existing library entries were left unchanged.`
      );
    } finally {
      setMalArtworkRepairing(false);
    }
  }, [cloudLoaded, items, loadedUserId, userId]);

  const handleLetterboxdImportFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      setImportStatus("Reading Letterboxd export…");
      try {
        const { parseLetterboxdFiles } = await import("@/lib/stackImporters");
      const parsed = await parseLetterboxdFiles(files);
        await enrichAndAppendImportCandidates(parsed, "Letterboxd films");
      } catch (error) {
        setImportStatus(error instanceof Error ? error.message : "Could not read the Letterboxd export.");
      }
    },
    [enrichAndAppendImportCandidates]
  );

  const updateImportCandidate = useCallback(
    (id: string, patch: Partial<StackImportCandidate>) => {
      setImportCandidates((prev) =>
        prev.map((candidate) => (candidate.id === id ? { ...candidate, ...patch } : candidate))
      );
    },
    []
  );

  const matchImportMetadata = useCallback(async () => {
    const selected = importCandidates.filter(
      (candidate) => candidate.selected && !importDuplicateIds.has(candidate.id)
    );
    if (!selected.length) {
      setImportStatus("Select at least one new entry to match.");
      return;
    }

    setImportMatching(true);
    setImportStatus(`Matching 0 / ${selected.length}…`);
    try {
      const matched = await mapImportWithConcurrency(
        selected,
        3,
        async (candidate) => matchImportCandidateMetadata(candidate),
        (done, total) => setImportStatus(`Matching ${done} / ${total}…`)
      );
      const byId = new Map(matched.map((candidate) => [candidate.id, candidate]));
      setImportCandidates((prev) => prev.map((candidate) => byId.get(candidate.id) ?? candidate));
      setImportStatus(
        `Metadata matching finished for ${matched.length} entries. Review low-confidence rows before importing.`
      );
    } catch (error) {
      setImportStatus(error instanceof Error ? error.message : "Metadata matching failed.");
    } finally {
      setImportMatching(false);
    }
  }, [importCandidates, importDuplicateIds]);

  const commitImportCandidates = useCallback(() => {
    const confirmedId = confirmedUserIdRef.current;
    if (!userId || !cloudLoaded || loadedUserId !== userId || confirmedId !== userId) {
      setImportStatus("Import blocked until this exact Stack account finishes secure cloud verification.");
      return;
    }

    const selected = importCandidates.filter((candidate) => candidate.selected);
    const newCandidates = selected.filter((candidate) => !importCandidateDuplicate(candidate, items));
    const skipped = selected.length - newCandidates.length;

    if (!newCandidates.length) {
      setImportStatus(
        skipped
          ? `Nothing added. ${skipped} selected entr${skipped === 1 ? "y was" : "ies were"} already in Stack.`
          : "Select at least one entry to import."
      );
      return;
    }

    const malMissingArtwork = newCandidates.filter(
      (candidate) => candidate.source === "myanimelist" && !candidate.posterUrl
    );
    if (malMissingArtwork.length) {
      setImportStatus(
        `Import paused: ${malMissingArtwork.length} selected MAL entr${malMissingArtwork.length === 1 ? "y is" : "ies are"} still missing cover artwork. Use Retry posters & metadata, or deselect those rows before importing. Nothing was added.`
      );
      return;
    }

    const importedAt = new Date().toISOString();
    const newItems: MediaItem[] = newCandidates.map((candidate, index) => {
      const progressTotal = candidate.progressTotal;
      const progressCur =
        candidate.status === "completed" && progressTotal
          ? progressTotal
          : candidate.progressCur;
      const rawFinishDate = String(candidate.dateFinished || "").trim();
      const importedFinishDate = rawFinishDate || (candidate.status === "completed" ? UNKNOWN_FINISH_DATE : undefined);
      const createdAt = isKnownFinishDate(importedFinishDate)
        ? `${importedFinishDate}T12:00:00.000Z`
        : new Date(Date.now() + index).toISOString();

      return {
        id:
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `${Date.now()}-${index}-${Math.random().toString(36).slice(2)}`,
        title: candidate.title.trim(),
        type: candidate.type as MediaType,
        rating: candidate.rating,
        posterUrl: candidate.posterUrl,
        tmdbId: candidate.tmdbId,
        tmdbType: candidate.tmdbType,
        igdbId: candidate.igdbId,
        anilistId: candidate.anilistId,
        anilistType: candidate.anilistType,
        inTheaters: candidate.inTheaters,
        dateFinished: importedFinishDate,
        notes: candidate.notes,
        rewatchCount: candidate.rewatchCount,
        runtime: candidate.runtime,
        runtimeUnit: candidate.type === "anime" && candidate.runtime ? "episode" as const : undefined,
        status: candidate.status as Status,
        tags: uniqTags(candidate.tags ?? []),
        createdAt,
        updatedAt: importedAt,
        favorite: false,
        isPrivate: false,
        progressCur,
        progressTotal,
        importSource: candidate.source,
        importExternalId: candidate.externalId,
        importedAt,
        importYearMonth: candidate.importYearMonth,
      };
    });

    setItems((prev) => [...newItems, ...prev]);
    const importedIds = new Set(newCandidates.map((candidate) => candidate.id));
    setImportCandidates((prev) =>
      prev.map((candidate) =>
        importedIds.has(candidate.id)
          ? {
              ...candidate,
              selected: false,
              warnings: uniqTags([...(candidate.warnings ?? []), "Imported into Stack."]),
            }
          : candidate
      )
    );
    setImportStatus(
      `Added ${newItems.length} new entr${newItems.length === 1 ? "y" : "ies"} to Stack${
        skipped ? `; skipped ${skipped} existing entr${skipped === 1 ? "y" : "ies"}` : ""
      }. Your normal secure save will persist this one merged library update.`
    );
  }, [cloudLoaded, importCandidates, items, loadedUserId, userId]);

  const exportStackBackup = useCallback(() => {
    const confirmedId = confirmedUserIdRef.current;
    if (!userId || !cloudLoaded || loadedUserId !== userId || confirmedId !== userId) {
      setImportStatus("Backup export is locked until this exact Stack account finishes secure cloud verification.");
      return;
    }

    const normalizedSettings = normalizeSettings(settings);
    const backup: StackBackupFileV1 = {
      format: "stack-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      sourceUserId: userId,
      sourceEmail: authEmail || undefined,
      data: {
        ...cloudExtraData,
        items,
        settings: normalizedSettings,
        feedback: feedbackEntries,
      },
      browserPreferences: { boardView },
    };

    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const day = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `stack-backup-${day}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setImportStatus(`Exported a full Stack backup with ${items.length} library entries.`);
  }, [authEmail, boardView, cloudExtraData, cloudLoaded, feedbackEntries, items, loadedUserId, settings, userId]);

  const handleStackBackupFile = useCallback(async (file: File | null) => {
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text()) as unknown;
      const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as any) : null;
      if (obj?.format !== "stack-backup" || obj?.version !== 1 || !obj?.data || typeof obj.data !== "object") {
        throw new Error("This is not a supported Stack backup file.");
      }
      if (!Array.isArray(obj.data.items)) throw new Error("The Stack backup does not contain a valid items array.");
      if (!obj.data.settings || typeof obj.data.settings !== "object") throw new Error("The Stack backup is missing settings.");
      if (!Array.isArray(obj.data.feedback)) throw new Error("The Stack backup does not contain a valid feedback array.");

      const validItems = obj.data.items.filter(
        (item: any) => item && typeof item.id === "string" && typeof item.title === "string"
      ) as MediaItem[];
      if (validItems.length !== obj.data.items.length) {
        throw new Error("The Stack backup contains malformed library entries and was not loaded.");
      }

      const backup: StackBackupFileV1 = {
        format: "stack-backup",
        version: 1,
        exportedAt: String(obj.exportedAt || ""),
        sourceUserId: String(obj.sourceUserId || ""),
        sourceEmail: obj.sourceEmail ? String(obj.sourceEmail) : undefined,
        data: { ...obj.data, items: validItems },
        browserPreferences:
          obj.browserPreferences && typeof obj.browserPreferences === "object"
            ? { boardView: typeof obj.browserPreferences.boardView === "boolean" ? obj.browserPreferences.boardView : undefined }
            : undefined,
      };

      setPendingStackBackup({ fileName: file.name, backup });
      setImportStatus(
        `Loaded backup preview: ${validItems.length} library entries from ${backup.exportedAt ? new Date(backup.exportedAt).toLocaleString() : "an unknown export date"}. Nothing has been restored yet.`
      );
    } catch (error) {
      setPendingStackBackup(null);
      setImportStatus(error instanceof Error ? error.message : "Could not read this Stack backup.");
    }
  }, []);


  // ================= FRIENDS =================
  const [inputUsername, setInputUsername] = useState("");
  const [friendStatus, setFriendStatus] = useState("");
  const [friendsRefreshing, setFriendsRefreshing] = useState(false);

  const [incomingRequests, setIncomingRequests] = useState<
    Array<{
      id: string;
      requester_id: string;
      requested_id: string;
      status: string;
      created_at?: string;
      requester?: { username?: string | null; display_name?: string | null } | null;
    }>
  >([]);

  const [outgoingRequests, setOutgoingRequests] = useState<
    Array<{
      id: string;
      requester_id: string;
      requested_id: string;
      status: string;
      created_at?: string;
      requested?: { username?: string | null; display_name?: string | null } | null;
    }>
  >([]);

  const [friendsList, setFriendsList] = useState<
    Array<{
      friend_id: string;
      friend?: { username?: string | null; display_name?: string | null } | null;
    }>
  >([]);

  const [selectedFriendProfileId, setSelectedFriendProfileId] = useState<string | null>(null);
  const [friendProfileView, setFriendProfileView] = useState<"all" | Status>("all");
  const [friendProfileQuery, setFriendProfileQuery] = useState("");
  const [friendProfileSortMode, setFriendProfileSortMode] = useState<SortMode>("updated");
  const [friendLayout,setFriendLayout]=useState("poster");
  const [friendFormat,setFriendFormat]=useState("all");
  useEffect(()=>{setFriendLayout("poster");setFriendFormat("all")},[selectedFriendProfileId]);

  const isAdminUser = !!userId && STACK_ADMIN_USER_IDS.includes(userId);
  const [adminFeedbackRows, setAdminFeedbackRows] = useState<AdminFeedbackEntry[]>([]);
  const [adminFeedbackStatus, setAdminFeedbackStatus] = useState("");


  const seenPickKeysRef = useRef<Set<string>>(new Set());

  const [excludeTypes, setExcludeTypes] = useState<Set<MediaType>>(new Set());
  const toggleExclude = useCallback((t: MediaType) => {
    setExcludeTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  }, []);

  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const [ghostTitle, setGhostTitle] = useState<string>("");
  const [activeSuggestIdx, setActiveSuggestIdx] = useState(0);

  const [ratingText, setRatingText] = useState<string>("");
  const [isRewatch, setIsRewatch] = useState<boolean>(false);
  const [rewatchText, setRewatchText] = useState<string>("0");
  const lastRewatchOnRef = useRef<string>("1");

  useEffect(() => {
    const n = Math.floor(Number(rewatchText));
    if (Number.isFinite(n) && n > 0) lastRewatchOnRef.current = String(n);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [progressCurText, setProgressCurText] = useState<string>("");
  const [progressTotalText, setProgressTotalText] = useState<string>("");

  const [autoTags, setAutoTags] = useState<string[]>([]);
  const [manualTags, setManualTags] = useState<string[]>([]);

  const [editUndo,setEditUndo]=useState<{user:string;before:MediaItem;after:MediaItem}|null>(null);
  const pendingEdit=useRef<{user:string;id:string;stamp:string}|null>(null);
  const previousItems=useRef(items);
  useEffect(()=>{
    const request=pendingEdit.current;
    const previous=previousItems.current;
    previousItems.current=items;
    if(!request)return;
    pendingEdit.current=null;
    if(!userId || userId!==request.user || userId!==loadedUserId || !cloudLoaded)return;
    const before=previous.find(i=>i.id===request.id);
    const after=items.find(i=>i.id===request.id);
    if(before&&after&&after.updatedAt===request.stamp&&after!==before)setEditUndo({user:userId,before,after});
  },[items,userId,loadedUserId,cloudLoaded]);
  useEffect(()=>{if(editUndo){const t=setTimeout(()=>setEditUndo(null),7000);return ()=>clearTimeout(t)}},[editUndo]);
  const [undoState, setUndoState] = useState<{ item: MediaItem; index: number } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!userId || loadedUserId !== userId) return;
    try {
      localStorage.setItem(scopedLocalKey(LOCAL_BOARD_VIEW_KEY, userId), boardView ? "1" : "0");
    } catch {}
  }, [boardView, userId, loadedUserId]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const [form, setForm] = useState<Partial<MediaItem>>({
    title: "",
    type: "movie",
    status: DEFAULT_SETTINGS.defaultAddStatus,
    tags: [],
    inTheaters: false,
    notes: "",
    dateFinished: "",
    rewatchCount: 0,
    rating: undefined,
    posterUrl: "",
    posterOverrideUrl: "",
    tmdbId: undefined,
    tmdbType: undefined,
    igdbId: undefined,
    anilistId: undefined,
    anilistType: undefined,
    progressCur: undefined,
    progressTotal: undefined,
  });

  const formRef = useRef<Partial<MediaItem>>(form);
  useEffect(() => {
    formRef.current = form;
  }, [form]);

  useEffect(() => {
    const defaultStatus = settings.defaultAddStatus ?? DEFAULT_SETTINGS.defaultAddStatus;
    const hasStartedTyping = String(form.title || "").trim().length > 0;
    if (hasStartedTyping) return;
    setForm((prev) => ({ ...prev, status: defaultStatus }));
  }, [settings.defaultAddStatus, form.title]);

  const [friendsTab, setFriendsTab] = useState<"friends" | "requests" | "activity">("friends");
  const [friendsQuery, setFriendsQuery] = useState("");
  const [friendLibraryFriendId, setFriendLibraryFriendId] = useState<string>("all");
  const [friendLibraryStatus, setFriendLibraryStatus] = useState<FriendLibraryStatusFilter>("all");
  const [friendLibrarySortMode, setFriendLibrarySortMode] = useState<SortMode>("updated");
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>([]);
  const [collapsedStatuses, setCollapsedStatuses] = useState<Set<Status>>(new Set());

  const [feedbackType, setFeedbackType] = useState<"suggestion" | "problem">("suggestion");
  const [feedbackText, setFeedbackText] = useState("");

  const [round,rotate]=useState(0);

  const [friendActivityRows, setFriendActivityRows] = useState<Array<{ user_id: string; data: any }>>([]);
  const [friendActivityStatus, setFriendActivityStatus] = useState("");

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } })
  );

  const friendSettingsById = useMemo(() => {
    const map = new Map<string, StackSettings>();

    for (const row of friendActivityRows) {
      const settingsFromFriend = normalizeSettings(row?.data?.settings);
      map.set(row.user_id, settingsFromFriend);
    }

    return map;
  }, [friendActivityRows]);

  const friendSummaryById = useMemo(() => {
    const map = new Map<
      string,
      {
        visible: number;
        completed: number;
        active: number;
        latest?: MediaItem;
      }
    >();

    for (const row of friendActivityRows) {
      const visibleItems = Array.isArray(row?.data?.items)
        ? (row.data.items as MediaItem[]).filter((item) => item && !item.isPrivate)
        : [];

      const latest = sortMediaItems(visibleItems, "updated")[0];

      map.set(row.user_id, {
        visible: visibleItems.length,
        completed: visibleItems.filter((item) => item.status === "completed").length,
        active: visibleItems.filter((item) => item.status === "in_progress").length,
        latest,
      });
    }

    return map;
  }, [friendActivityRows]);

  const getFriendDisplay = useCallback(
    (
      friendId: string,
      profile?: { username?: string | null; display_name?: string | null } | null
    ) => {
      const nickname = settings.friendNicknames?.[friendId]?.trim();
      const friendSettings = friendSettingsById.get(friendId);
      const settingsDisplayName = friendSettings?.displayName?.trim();
      const settingsTag = friendSettings?.usernameTag?.trim();
      const profileDisplayName = profile?.display_name?.trim();
      const username = profile?.username?.trim();

      const baseName = settingsDisplayName || profileDisplayName || username || friendId;
      const tagLabel = settingsTag || (username ? `@${username}` : "");
      const primary = nickname || baseName;

      const secondaryParts = nickname ? [baseName, tagLabel, friendId] : [tagLabel, friendId];

      const secondary = secondaryParts
        .filter((x): x is string => !!x && x !== primary)
        .filter((x, idx, arr) => arr.indexOf(x) === idx)
        .join(" • ");

      return {
        primary,
        secondary: secondary || friendId,
        baseName,
        idTag: tagLabel,
        hasCustomTag: !!nickname,
      };
    },
    [friendSettingsById, settings.friendNicknames]
  );

  const friendsNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of friendsList) {
      map.set(f.friend_id, getFriendDisplay(f.friend_id, f.friend).primary);
    }
    return map;
  }, [friendsList, getFriendDisplay]);

  const updateSettings = useCallback((patch: Partial<StackSettings>) => {
    if (isStackColorTheme(patch.colorTheme)) {
      // Apply the selected palette immediately so the UI never paints one frame
      // with the previous/default theme before React commits the settings update.
      applyStackThemeToDocument(patch.colorTheme);
      saveLocalColorTheme(patch.colorTheme, userId);
    }

    if (typeof patch.backgroundImageUrl === "string") {
      // Backgrounds use the same pre-paint persistence strategy as color themes.
      // This prevents theme -> image flicker on refresh and route changes.
      applyStackBackgroundToDocument(patch.backgroundImageUrl);
      saveLocalBackgroundImage(patch.backgroundImageUrl, userId);
    }

    if (typeof patch.bannerImageUrl === "string") {
      // Banners are cached and preloaded before paint too, so the theme surface
      // does not flash through while the remote banner image is downloading.
      applyStackBannerToDocument(patch.bannerImageUrl);
      saveLocalBannerImage(patch.bannerImageUrl, userId);
    }

    if (
      patch.libraryStyle === "detailed" ||
      patch.libraryStyle === "poster" ||
      patch.libraryStyle === "classic"
    ) {
      saveLocalLibraryStyle(patch.libraryStyle, userId);
      setDisplayPreferencesReady(true);
    }

    if (patch.cornerStyle === "square" || patch.cornerStyle === "rounded") {
      saveLocalCornerStyle(patch.cornerStyle, userId);
    }

    // Surface is intentionally standardized to glass and the removed legacy
    // settings are normalized away rather than deleting any saved user data.
    const safePatch: Partial<StackSettings> = {
      ...patch,
      ...(patch.surfaceStyle ? { surfaceStyle: "glass" as StackSurfaceStyle } : {}),
      ...(patch.cornerStyle
        ? { cornerStyle: patch.cornerStyle === "square" ? "square" : "rounded" }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(patch, "reduceMotion")
        ? { reduceMotion: false }
        : {}),
    };

    setSettings((prev) => ({ ...prev, ...safePatch }));
  }, [userId]);

  useEffect(() => {
    if (typeof window === "undefined" || !userId) return;

    const themeKey = scopedLocalKey(LOCAL_COLOR_THEME_KEY, userId);
    const backgroundKey = scopedLocalKey(LOCAL_BACKGROUND_IMAGE_KEY, userId);
    const bannerKey = scopedLocalKey(LOCAL_BANNER_IMAGE_KEY, userId);
    const libraryKey = scopedLocalKey(LOCAL_LIBRARY_STYLE_KEY, userId);
    const cornerKey = scopedLocalKey(LOCAL_CORNER_STYLE_KEY, userId);

    const onStorage = (e: StorageEvent) => {
      if (e.key === themeKey && isStackColorTheme(e.newValue)) {
        applyStackThemeToDocument(e.newValue);
        setSettings((prev) => ({ ...prev, colorTheme: e.newValue as StackColorTheme }));
        return;
      }

      if (e.key === backgroundKey) {
        const nextBackground = String(e.newValue ?? "").trim();
        applyStackBackgroundToDocument(nextBackground);
        setSettings((prev) => ({ ...prev, backgroundImageUrl: nextBackground }));
        return;
      }

      if (e.key === bannerKey) {
        const nextBanner = String(e.newValue ?? "").trim();
        applyStackBannerToDocument(nextBanner);
        setSettings((prev) => ({ ...prev, bannerImageUrl: nextBanner }));
        return;
      }

      if (e.key === cornerKey && (e.newValue === "square" || e.newValue === "rounded")) {
        document.documentElement.dataset.stackCornerStyle = e.newValue;
        setSettings((prev) => ({ ...prev, cornerStyle: e.newValue as StackCornerStyle }));
        return;
      }

      if (
        e.key === libraryKey &&
        (e.newValue === "detailed" || e.newValue === "poster" || e.newValue === "classic")
      ) {
        document.documentElement.dataset.stackLibraryStyle = e.newValue;
        setSettings((prev) => ({ ...prev, libraryStyle: e.newValue as StackLibraryStyle }));
        setDisplayPreferencesReady(true);
      }
    };

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [userId]);

  const updateFriendNickname = useCallback((friendId: string, nickname: string) => {
    setSettings((prev) => {
      const nextNicknames = { ...(prev.friendNicknames ?? {}) };
      const cleanNickname = nickname.trim();

      if (cleanNickname) nextNicknames[friendId] = cleanNickname;
      else delete nextNicknames[friendId];

      return {
        ...prev,
        friendNicknames: nextNicknames,
      };
    });
  }, []);

  const toggleSelectedFriend = useCallback((friendId: string) => {
    setSelectedFriendIds((prev) =>
      prev.includes(friendId) ? prev.filter((id) => id !== friendId) : [...prev, friendId]
    );
  }, []);

  const toggleCollapsedStatus = useCallback((status: Status) => {
    setCollapsedStatuses((prev) => {
      const next = new Set(prev);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return next;
    });
  }, []);

  /* ================= NAV ================= */

  const libraryCounts = useMemo(() => {
    const counts: Record<string,number> = {all:items.length};
    for (const item of items) counts[item.status]=(counts[item.status]??0)+1;
    return counts;
  },[items]);
  const navMain = useMemo(
    () => [
      { href: "/", label: "All", key: "all" as StackView },
      { href: "/completed", label: "Completed", key: "completed" as StackView },
      { href: "/in-progress", label: "In Progress", key: "in_progress" as StackView },
      { href: "/planned", label: "Planned", key: "planned" as StackView },
      { href: "/dropped", label: "Dropped", key: "dropped" as StackView },
    ],
    []
  );

  const navActions = useMemo(
    () => [
      { href: "/feed", label: "Feed", key: "feed" as StackView, icon: "feed" as const },
      { href: "/discover", label: "Discover", key: "discover" as StackView, icon: "discover" as const },
      { href: "/add", label: "Add", key: "add" as StackView, icon: "plus" as const },
      { href: "/stats", label: "Stats", key: "stats" as StackView, icon: "pie" as const },
      { href: "/friends", label: "Friends", key: "friends" as StackView, icon: "users" as const },
      { href: "/feedback", label: "Feedback", key: "feedback" as StackView, icon: "feedback" as const },
      { href: "/settings", label: "Settings", key: "settings" as StackView, icon: "settings" as const },
    ],
    []
  );

  /* ================= LOCAL BACKUP ================= */

  const loadLocalBackup = useCallback((uid?: string | null): MediaItem[] | null => {
    const cleanUid = String(uid ?? "").trim();
    if (!cleanUid) return null;

    try {
      const keys = [backupKeyForUser(cleanUid), lastGoodKeyForUser(cleanUid)];
      for (const key of keys) {
        const parsed = parseBackupItems(localStorage.getItem(key));
        if (parsed && parsed.length > 0) return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  const saveLocalBackup = useCallback((next: MediaItem[], uid?: string | null) => {
    const cleanUid = String(uid ?? "").trim();
    if (!cleanUid) return;

    try {
      const primaryKey = backupKeyForUser(cleanUid);
      const lastGoodKey = lastGoodKeyForUser(cleanUid);
      const existingPrimary = parseBackupItems(localStorage.getItem(primaryKey));
      const existingLastGood = parseBackupItems(localStorage.getItem(lastGoodKey));
      const bestExisting = [existingPrimary, existingLastGood]
        .filter((x): x is MediaItem[] => Array.isArray(x) && x.length > 0)
        .sort((a, b) => b.length - a.length)[0];

      if (next.length === 0 && bestExisting && bestExisting.length > 0) {
        console.warn(
          `Blocked empty local backup overwrite for ${cleanUid}. Existing backup has ${bestExisting.length} items.`
        );
        return;
      }

      localStorage.setItem(primaryKey, JSON.stringify(next));
      if (next.length > 0) {
        localStorage.setItem(lastGoodKey, JSON.stringify(next));
      }
    } catch {}
  }, []);

  /* ================= SUPABASE ================= */

  type ProfileRow = { id: string; username: string | null; display_name?: string | null };

  type IncomingRequestRow = {
    id: string;
    requester_id: string;
    requested_id: string;
    status: "pending" | "accepted" | "declined";
    created_at?: string;
    requester?: { username?: string | null; display_name?: string | null } | null;
  };

  type OutgoingRequestRow = {
    id: string;
    requester_id: string;
    requested_id: string;
    status: "pending" | "accepted" | "declined";
    created_at?: string;
    requested?: { username?: string | null; display_name?: string | null } | null;
  };

  type FriendRow = {
    friend_id: string;
    friend?: { username?: string | null; display_name?: string | null } | null;
  };

  const findProfileByUsernameOrDisplayName = useCallback(
    async (input: string): Promise<{ profile: ProfileRow | null; ambiguous?: boolean }> => {
      const q = input.trim();
      if (!q) return { profile: null };

      const normalizeLookup = (value: unknown) =>
        String(value ?? "")
          .trim()
          .replace(/^@+/, "")
          .replace(/\s+/g, " ")
          .toLowerCase();

      const cleanQ = q.replace(/^@+/, "").trim();
      const qNorm = normalizeLookup(q);

      const dedupeMatches = (rows: ProfileRow[]) => {
        const map = new Map<string, ProfileRow>();
        for (const row of rows) {
          if (!row?.id) continue;
          if (!map.has(row.id)) map.set(row.id, row);
        }
        return Array.from(map.values());
      };

      const resolveMatches = (rows: ProfileRow[]) => {
        const matches = dedupeMatches(rows);
        if (matches.length === 1) return { profile: matches[0] };
        if (matches.length > 1) return { profile: null, ambiguous: true };
        return { profile: null };
      };

      const { data: usernameMatches, error: usernameError } = await supabase
        .from("profiles")
        .select("id, username, display_name")
        .ilike("username", cleanQ)
        .limit(3);

      if (usernameError) console.error(usernameError);
      const exactUsername = resolveMatches((usernameMatches ?? []) as ProfileRow[]);
      if (exactUsername.profile || exactUsername.ambiguous) return exactUsername;

      const { data: exactDisplayMatches, error: exactDisplayError } = await supabase
        .from("profiles")
        .select("id, username, display_name")
        .ilike("display_name", q)
        .limit(3);

      if (exactDisplayError) {
        console.error(exactDisplayError);
        return { profile: null };
      }

      const exactProfileDisplay = resolveMatches((exactDisplayMatches ?? []) as ProfileRow[]);
      if (exactProfileDisplay.profile || exactProfileDisplay.ambiguous) return exactProfileDisplay;

      const { data: stackRows, error: stackRowsError } = await supabase.rpc("stack_visible_friends_v1");

      if (stackRowsError) console.warn(stackRowsError);

      const stackProfiles = ((stackRows ?? []) as Array<{ user_id: string; data: any }>)
        .map((row) => {
          const rowSettings = normalizeSettings(row?.data?.settings);
          const displayName = rowSettings.displayName?.trim() || "";
          const usernameTag = rowSettings.usernameTag?.trim() || "";

          return {
            profile: {
              id: row.user_id,
              username: usernameTag ? usernameTag.replace(/^@+/, "") : null,
              display_name: displayName || usernameTag || null,
            } satisfies ProfileRow,
            displayName,
            usernameTag,
          };
        })
        .filter((row) => row.profile.id);

      const exactStackMatches = stackProfiles
        .filter(
          (row) =>
            normalizeLookup(row.displayName) === qNorm ||
            normalizeLookup(row.usernameTag) === qNorm
        )
        .map((row) => row.profile);

      const exactStackDisplay = resolveMatches(exactStackMatches);
      if (exactStackDisplay.profile || exactStackDisplay.ambiguous) return exactStackDisplay;

      const { data: partialDisplayMatches, error: partialDisplayError } = await supabase
        .from("profiles")
        .select("id, username, display_name")
        .ilike("display_name", `%${q}%`)
        .limit(3);

      if (partialDisplayError) {
        console.error(partialDisplayError);
        return { profile: null };
      }

      const partialProfileDisplay = resolveMatches((partialDisplayMatches ?? []) as ProfileRow[]);
      if (partialProfileDisplay.profile || partialProfileDisplay.ambiguous) return partialProfileDisplay;

      const partialStackMatches = stackProfiles
        .filter((row) => {
          const display = normalizeLookup(row.displayName);
          const tag = normalizeLookup(row.usernameTag);
          return (display && display.includes(qNorm)) || (tag && tag.includes(qNorm));
        })
        .map((row) => row.profile);

      const partialStackDisplay = resolveMatches(partialStackMatches);
      if (partialStackDisplay.profile || partialStackDisplay.ambiguous) return partialStackDisplay;

      return { profile: null };
    },
    []
  );

  const loadFriends = useCallback(
    async (uid?: string) => {
      const me = uid ?? userId;
      if (!me) return;

      const { data, error } = await supabase
        .from("friends")
        .select("friend_id, friend:friend_id(username, display_name)")
        .eq("user_id", me);

      if (error) {
        console.error(error);
        return;
      }

      if (activeAuthUserRef.current !== me) return;
      setFriendsList((data ?? []) as FriendRow[]);
    },
    [userId]
  );

  const loadIncomingFriendRequests = useCallback(
    async (uid?: string) => {
      const me = uid ?? userId;
      if (!me) return;

      const { data, error } = await supabase
        .from("friend_requests")
        .select(
          "id, requester_id, requested_id, status, created_at, requester:requester_id(username, display_name)"
        )
        .eq("requested_id", me)
        .eq("status", "pending")
        .order("created_at", { ascending: false });

      if (error) {
        console.error(error);
        return;
      }

      if (activeAuthUserRef.current !== me) return;
      setIncomingRequests((data ?? []) as IncomingRequestRow[]);
    },
    [userId]
  );

  const loadOutgoingFriendRequests = useCallback(
    async (uid?: string) => {
      const me = uid ?? userId;
      if (!me) return;

      const { data, error } = await supabase
        .from("friend_requests")
        .select(
          "id, requester_id, requested_id, status, created_at, requested:requested_id(username, display_name)"
        )
        .eq("requester_id", me)
        .eq("status", "pending")
        .order("created_at", { ascending: false });

      if (error) {
        console.error(error);
        return;
      }

      if (activeAuthUserRef.current !== me) return;
      setOutgoingRequests((data ?? []) as OutgoingRequestRow[]);
    },
    [userId]
  );

  async function acceptFriendRequest(
    requestId: string,
    _requesterId?: string,
    opts?: { skipReload?: boolean; me?: string }
  ) {
    const me = opts?.me ?? userId;

    if (!me) {
      setFriendStatus("You must be logged in.");
      return;
    }

    setFriendStatus("Accepting friend request…");

    const { error } = await supabase.rpc("accept_friend_request", {
      p_request_id: requestId,
    });

    if (error) {
      console.error(error);
      setFriendStatus(error.message || "Failed to accept friend request.");
      return;
    }

    setFriendStatus("Friend added ✓");

    if (opts?.skipReload) return;

    await Promise.all([
      loadIncomingFriendRequests(me),
      loadOutgoingFriendRequests(me),
      loadFriends(me),
    ]);
  }

  async function declineFriendRequest(requestId: string) {
    if (!userId) return;

    const { error } = await supabase
      .from("friend_requests")
      .update({ status: "declined" })
      .eq("id", requestId)
      .eq("requested_id", userId)
      .eq("status", "pending");

    if (error) {
      console.error(error);
      setFriendStatus(error.message || "Failed to decline request.");
      return;
    }

    setFriendStatus("Friend request declined.");

    await Promise.all([
      loadIncomingFriendRequests(userId),
      loadOutgoingFriendRequests(userId),
    ]);
  }

  async function cancelOutgoingFriendRequest(requestId: string) {
    if (!userId) return;

    const { error } = await supabase
      .from("friend_requests")
      .delete()
      .eq("id", requestId)
      .eq("requester_id", userId)
      .eq("status", "pending");

    if (error) {
      console.error(error);
      setFriendStatus(error.message || "Failed to cancel friend request.");
      return;
    }

    setFriendStatus("Friend request canceled.");
    await loadOutgoingFriendRequests(userId);
  }

  async function removeFriend(friendId: string) {
    if (!userId) return;

    const friendName = friendsNameById.get(friendId) ?? friendId;
    const confirmed =
      typeof window === "undefined"
        ? true
        : window.confirm(`Remove ${friendName} from your friends list?`);

    if (!confirmed) return;

    const { error } = await supabase.rpc("stack_remove_friend_v1", {other_id: friendId});

    if (error) {
      console.error(error);
      setFriendStatus(error.message || "Failed to remove friend.");
      return;
    }



    setSettings((prev) => {
      const nextNicknames = { ...(prev.friendNicknames ?? {}) };
      delete nextNicknames[friendId];
      return { ...prev, friendNicknames: nextNicknames };
    });

    setSelectedFriendProfileId((prev) => (prev === friendId ? null : prev));
    setSelectedFriendIds((prev) => prev.filter((id) => id !== friendId));
    setFriendActivityRows((prev) => prev.filter((row) => row.user_id !== friendId));
    setFriendLibraryFriendId((prev) => (prev === friendId ? "all" : prev));
    setFriendStatus(`Removed ${friendName} from your friends list.`);

    await loadFriends(userId);
  }

  async function sendFriendRequest() {
    setFriendStatus("");

    if (!userId) {
      setFriendStatus("You must be logged in.");
      return;
    }

    const { profile, ambiguous } = await findProfileByUsernameOrDisplayName(inputUsername);

    if (ambiguous) {
      setFriendStatus(
        "More than one person matches that display name. Ask them for their exact Stack username."
      );
      return;
    }

    if (!profile?.id) {
      setFriendStatus("User not found. Try their Stack username, display name, or custom ID tag.");
      return;
    }

    const profileLabel = profile.display_name?.trim() || profile.username?.trim() || "that user";

    if (profile.id === userId) {
      setFriendStatus("You can't friend yourself 💀");
      return;
    }

    const { data: existingFriend, error: friendCheckErr } = await supabase
      .from("friends")
      .select("friend_id")
      .eq("user_id", userId)
      .eq("friend_id", profile.id)
      .maybeSingle();

    if (friendCheckErr) console.error(friendCheckErr);

    if (existingFriend?.friend_id) {
      setFriendStatus(`You're already friends with ${profileLabel}.`);
      return;
    }

    const { data: existingReq, error: reqErr } = await supabase
      .from("friend_requests")
      .select("id, status, requester_id, requested_id")
      .or(
        `and(requester_id.eq.${userId},requested_id.eq.${profile.id}),and(requester_id.eq.${profile.id},requested_id.eq.${userId})`
      )
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (reqErr) console.error(reqErr);

    if (existingReq?.id && existingReq.status === "pending") {
      if (existingReq.requester_id === profile.id && existingReq.requested_id === userId) {
        setFriendStatus(`${profileLabel} already sent you a request — accepting it…`);
        await acceptFriendRequest(existingReq.id, profile.id);
        setInputUsername("");
        setFriendsTab("friends");
        return;
      }

      setFriendStatus(`You already sent a pending request to ${profileLabel}.`);
      return;
    }

    const { error } = await supabase.from("friend_requests").insert({
      requester_id: userId,
      requested_id: profile.id,
      status: "pending",
    });

    if (error) {
      console.error(error);
      setFriendStatus(error.message || "Failed to send request.");
      return;
    }

    setFriendStatus(`Friend request sent to ${profileLabel}.`);
    setInputUsername("");
    setFriendsTab("requests");
    await loadOutgoingFriendRequests(userId);
  }

  const parseFeedbackEntries = (rawFeedback: unknown): FeedbackEntry[] => {
    return Array.isArray(rawFeedback)
      ? (rawFeedback as any[])
          .filter((x) => x && typeof x.id === "string" && typeof x.message === "string")
          .map((x) => ({
            id: x.id,
            type: x.type === "problem" ? "problem" : "suggestion",
            message: String(x.message),
            createdAt: typeof x.createdAt === "string" ? x.createdAt : new Date().toISOString(),
            status: x.status === "reviewed" || x.status === "done" ? x.status : "new",
          }))
      : [];
  };

  const applyLoadedSettings = useCallback((rawSettings: unknown, uidStr: string) => {
    const nextSettings = normalizeSettings(rawSettings);
    const theme = nextSettings.colorTheme ?? DEFAULT_SETTINGS.colorTheme;
    const background = String(nextSettings.backgroundImageUrl ?? "").trim();
    const banner = String(nextSettings.bannerImageUrl ?? "").trim();

    if (isStackColorTheme(theme)) {
      applyStackThemeToDocument(theme);
      saveLocalColorTheme(theme, uidStr);
    }

    applyStackBackgroundToDocument(background);
    saveLocalBackgroundImage(background, uidStr);
    applyStackBannerToDocument(banner);
    saveLocalBannerImage(banner, uidStr);

    const libraryStyle = nextSettings.libraryStyle ?? DEFAULT_SETTINGS.libraryStyle;
    saveLocalLibraryStyle(libraryStyle, uidStr);
    saveLocalCornerStyle(nextSettings.cornerStyle === "square" ? "square" : "rounded", uidStr);

    try {
      const savedBoard = localStorage.getItem(scopedLocalKey(LOCAL_BOARD_VIEW_KEY, uidStr));
      if (savedBoard === null) {
        setBoardView(
          (nextSettings.defaultBoardView ?? DEFAULT_SETTINGS.defaultBoardView) === "board"
        );
      }
    } catch {}

    setDisplayPreferencesReady(true);

    const normalizedForState = {
      ...nextSettings,
      surfaceStyle: "glass" as StackSurfaceStyle,
      cornerStyle: nextSettings.cornerStyle === "square" ? "square" as StackCornerStyle : "rounded" as StackCornerStyle,
      reduceMotion: false,
    };

    setSettings(normalizedForState);
    return normalizedForState;
  }, []);

  const restorePendingStackBackup = useCallback(() => {
    const pending = pendingStackBackup;
    const confirmedId = confirmedUserIdRef.current;
    if (!pending) {
      setImportStatus("Choose a Stack backup file first.");
      return;
    }
    if (!userId || !cloudLoaded || loadedUserId !== userId || confirmedId !== userId) {
      setImportStatus("Backup restore is locked until this exact Stack account finishes secure cloud verification.");
      return;
    }
    if (!pending.backup.sourceUserId || pending.backup.sourceUserId !== userId) {
      setImportStatus("Restore blocked: this backup belongs to a different Stack user ID. No data was changed.");
      return;
    }

    const nextItems = pending.backup.data.items;
    const nextFeedback = parseFeedbackEntries(pending.backup.data.feedback);
    const nextExtraData = omitKnownDataKeys(pending.backup.data);
    const nextSettings = normalizeSettings(pending.backup.data.settings);
    const sourceLabel = pending.backup.sourceEmail || `${pending.backup.sourceUserId.slice(0, 8)}…`;
    const ok = window.confirm(
      `Restore ${nextItems.length} library entries and all Stack settings from ${sourceLabel}? This will replace the current account payload with the selected backup.`
    );
    if (!ok) return;

    setItems(nextItems);
    setFeedbackEntries(nextFeedback);
    setCloudExtraData(nextExtraData);
    applyLoadedSettings(nextSettings, userId);

    if (typeof pending.backup.browserPreferences?.boardView === "boolean") {
      const nextBoardView = pending.backup.browserPreferences.boardView;
      setBoardView(nextBoardView);
      try {
        localStorage.setItem(scopedLocalKey(LOCAL_BOARD_VIEW_KEY, userId), nextBoardView ? "1" : "0");
      } catch {}
    }

    setImportStatus(
      `Restored ${nextItems.length} entries and account settings in memory. Stack's normal verified save is persisting the backup to this account now.`
    );
  }, [applyLoadedSettings, cloudLoaded, loadedUserId, pendingStackBackup, userId]);

  const loadCloud = useCallback(
    async (uidStr: string, options?: { background?: boolean }) => {
      // Never replace unsaved edits or a pending save with a cloud snapshot.
      if (options?.background && (cloudDirtyRef.current || savePendingCountRef.current > 0)) {
        return;
      }
      if (!options?.background) setSyncFailed(false);
      const loadVersion=versionRef.current;
      const generation = ++loadGenerationRef.current;
      const isCurrentLoad = () =>
        generation === loadGenerationRef.current &&
        activeAuthUserRef.current === uidStr &&
        confirmedUserIdRef.current === uidStr;

      if (!options?.background) {
        loadedUserIdRef.current = null;
        lastPersistedFingerprintRef.current = "";
        setLoadedUserId(null);
        setSaveStatus("Loading…");
        setCloudLoaded(false);
      }

      // Keep an existing user-scoped local backup only as an emergency copy.
      // It is NEVER automatically applied to cloud data or to another account.
      const localBackup = loadLocalBackup(uidStr);
      const localBackupCount = localBackup?.length ?? 0;

      let { data, error } = await supabase
        .from("media_items")
        .select("data,updated_at")
        .eq("user_id", uidStr)
        .abortSignal(AbortSignal.timeout(20000))
        .maybeSingle();

      if (!isCurrentLoad()) return;
      if (error && !options?.background) setSyncFailed(true);

      if (error) {
        console.error(error);
        setSaveStatus(
          localBackupCount > 0
            ? `Cloud load failed. Your ${localBackupCount}-item local backup is preserved, but automatic recovery is disabled.`
            : "Cloud load failed. Editing is locked to protect your account data."
        );
        return;
      }

      if (!data) {
        // Only a *recently created* exact verified Auth account can initialize
        // empty storage; established accounts always fail closed.
        // Never use UPSERT: a duplicate means another initialization won the race.
        const { data: identity, error: identityError } = await supabase.auth.getUser();
        const verified = identity?.user;
        const createdAt = Date.parse(String(verified?.created_at || ""));
        const isFreshVerifiedAccount =
          !identityError && verified?.id === uidStr &&
          activeAuthUserRef.current === uidStr &&
          confirmedUserIdRef.current === uidStr &&
          localBackupCount === 0 && Number.isFinite(createdAt) &&
          Date.now() >= createdAt && Date.now() - createdAt <= 24 * 60 * 60 * 1000;
        if (!isFreshVerifiedAccount) {
          setSaveStatus(
            localBackupCount > 0
              ? `Account storage row is missing. Your ${localBackupCount}-item backup is preserved; nothing was written.`
              : "Established account storage is missing. Initialization blocked to protect data."
          );
          return;
        }

        // Profile is also strictly insert-only, and a preexisting profile is untouched.
        const { data: existingProfile, error: profileReadError } = await supabase
          .from("profiles").select("id").eq("id", uidStr).maybeSingle();
        if (!profileReadError && !existingProfile && isCurrentLoad()) {
          const { error: profileInsertError } = await supabase.from("profiles").insert({ id: uidStr });
          if (profileInsertError && profileInsertError.code !== "23505") {
            console.warn("Stack profile initialization requires attention:", profileInsertError.message);
          }
        }

        if (!isCurrentLoad()) return;
        const insert = await supabase.from("media_items").insert({
          user_id: uidStr,
          data: { items: [], settings: { ...DEFAULT_SETTINGS }, feedback: [] },
        });
        if (insert.error && insert.error.code !== "23505") {
          console.error("Stack initial storage create failed", insert.error);
          setSaveStatus("New account storage could not be initialized. No existing row was replaced.");
          return;
        }
        const retry = await supabase.from("media_items")
          .select("data,updated_at").eq("user_id", uidStr).maybeSingle();
        if (!isCurrentLoad()) return;
        if (retry.error || !retry.data) {
          setSaveStatus("New account storage could not be verified. No existing row was changed.");
          return;
        }
        data = retry.data;
        error = retry.error;
      }

      if (options?.background && versionRef.current?.user === uidStr && versionRef.current.stamp === data.updated_at) return;
      const raw = data.data as unknown;
      const rawObj =
        raw && typeof raw === "object" && raw !== null && !Array.isArray(raw)
          ? (raw as any)
          : null;

      const parsedItems =
        rawObj && "items" in rawObj && Array.isArray(rawObj.items)
          ? (rawObj.items as any[])
              .filter((x) => x && typeof x.id === "string" && typeof x.title === "string")
              .map((x) => x as MediaItem)
          : Array.isArray(raw)
          ? (raw as any[])
              .filter((x) => x && typeof x.id === "string" && typeof x.title === "string")
              .map((x) => x as MediaItem)
          : null;

      if (!isCurrentLoad()) return;

      if (!parsedItems) {
        setSaveStatus(
          localBackupCount > 0
            ? `Cloud data could not be validated. Your ${localBackupCount}-item local backup is preserved; editing is locked.`
            : "Cloud data could not be validated. Editing is locked."
        );
        return;
      }

      // Do not swap the currently edited state for a background snapshot.
      if (options?.background && (versionRef.current!==loadVersion || cloudDirtyRef.current || savePendingCountRef.current > 0 || document.querySelector("dialog[open]"))) return;

      // The cloud row is authoritative. Local backups are refreshed FROM cloud,
      // never the other way around automatically.
      const loadedSettings = applyLoadedSettings(rawObj?.settings, uidStr);
      const loadedFeedback = parseFeedbackEntries(rawObj?.feedback);
      const loadedExtraData = omitKnownDataKeys(raw);

      setItems(parsedItems);
      setFeedbackEntries(loadedFeedback);
      setCloudExtraData(loadedExtraData);
      saveLocalBackup(parsedItems, uidStr);
      saveSessionDisplayCache(
        uidStr,
        parsedItems,
        loadedSettings,
        loadedFeedback,
        loadedExtraData
      );
      setHasSessionDisplayCache(true);

      loadedUserIdRef.current = uidStr;
      versionRef.current = {user: uidStr, stamp: data.updated_at};
      lastPersistedFingerprintRef.current = persistenceFingerprint(
        parsedItems,
        loadedSettings,
        loadedFeedback
      );
      setLoadedUserId(uidStr);
      setCloudLoaded(true);
      cloudDirtyRef.current = false;
      setSaveStatus(
        parsedItems.length === 0 && localBackupCount > 0
          ? `Loaded empty cloud library. A ${localBackupCount}-item local backup was preserved and was not applied automatically.`
          : options?.background ? "Synced changes from another device" : "Loaded"
      );
    },
    [loadLocalBackup, saveLocalBackup, applyLoadedSettings]
  );

  const saveCloud = useCallback(
    async (
      uidStr: string,
      next: MediaItem[],
      nextSettings: StackSettings,
      nextFeedback: FeedbackEntry[]
    ) => {
      savePendingCountRef.current += 1;
      const commit = async () => {
      if (
        activeAuthUserRef.current !== uidStr ||
        confirmedUserIdRef.current !== uidStr ||
        loadedUserIdRef.current !== uidStr ||
        !cloudLoaded
      ) {
        return;
      }

      // Re-verify the authenticated user against Supabase Auth before EVERY
      // cloud write. getUser() performs a server-backed authenticity check.
      const { data: verifiedAuth, error: verifiedAuthError } =
        await supabase.auth.getUser();

      if (
        verifiedAuthError ||
        !verifiedAuth.user ||
        verifiedAuth.user.id !== uidStr ||
        activeAuthUserRef.current !== uidStr ||
        confirmedUserIdRef.current !== uidStr ||
        loadedUserIdRef.current !== uidStr
      ) {
        console.error("Blocked Stack save because the verified auth user did not match the loaded account.");
        setSaveStatus("Save blocked: account verification changed. Reload or sign in again.");
        return;
      }

      // Protect against accidental whole-library wipes. A legitimate zero-item
      // reset should be a separate explicit recovery/admin operation, never an
      // automatic state transition.
      if (next.length === 0) {
        const backup = loadLocalBackup(uidStr);
        if (backup && backup.length > 0) {
          setSaveStatus(
            `Blocked empty cloud save. Your ${backup.length}-item user backup remains preserved.`
          );
          return;
        }
      }

      const normalizedSettings = normalizeSettings(nextSettings);
      const fingerprint = persistenceFingerprint(
        next,
        normalizedSettings,
        nextFeedback
      );

      // Loading the cloud row should not immediately write it back again.
      if (
        fingerprint &&
        fingerprint === lastPersistedFingerprintRef.current
      ) {
        return;
      }

      const dataPayload = {
        ...cloudExtraData,
        items: next,
        settings: normalizedSettings,
        feedback: nextFeedback,
      };

      // Save the local copy only after the exact authenticated account has been
      // verified. It is scoped by UUID and can never be used automatically to
      // overwrite cloud data.
      saveLocalBackup(next, uidStr);
      setSaveStatus("Saving…");

      // UPDATE only. Never UPSERT from the browser. If the account row is
      // missing, fail closed instead of creating/replacing data unexpectedly.
      const version = versionRef.current;
      if (!version?.stamp || version.user !== uidStr) {
        setSaveStatus("Cloud version unavailable. Export your local changes before reloading.");
        return;
      }
      const { data: updatedRow, error } = await supabase
        .from("media_items")
        .update({ data: dataPayload })
        .eq("user_id", uidStr)
        .eq("updated_at",version.stamp)
        .select("user_id,updated_at")
        .maybeSingle();
      if (versionRef.current !== version || activeAuthUserRef.current !== uidStr) return;

      if (error) {
        console.error(error);
        setSaveStatus("Saved to your local backup only (cloud error). No other account was touched.");
        return;
      }

      if (!updatedRow?.user_id || updatedRow.user_id !== uidStr) {
        setSaveStatus("Cloud data changed or is unavailable. Export your local edits before reloading. No cloud changes were made.");
        return;
      }
      versionRef.current = {user: uidStr, stamp: updatedRow.updated_at};

      lastPersistedFingerprintRef.current = fingerprint;
      cloudDirtyRef.current = currentDraftFingerprintRef.current !== fingerprint;
      saveSessionDisplayCache(
        uidStr,
        next,
        normalizedSettings,
        nextFeedback,
        cloudExtraData
      );
      setHasSessionDisplayCache(true);
      setSaveStatus("Saved");
      };
      const queued = persistQueueRef.current.catch(() => {}).then(commit);
      persistQueueRef.current = queued.then(() => {}, () => {});
      try { await queued; }
      catch {if(activeAuthUserRef.current===uidStr)setSaveStatus("Sync interrupted. Keep Stack open and retry when connected.");}
      finally { savePendingCountRef.current = Math.max(0, savePendingCountRef.current - 1); }
    },
    [cloudLoaded, saveLocalBackup, loadLocalBackup, cloudExtraData]
  );

  useEffect(() => {
    if (!userId || loadedUserId !== userId) return;

    Promise.all([
      loadIncomingFriendRequests(userId),
      loadOutgoingFriendRequests(userId),
      loadFriends(userId),
    ]);
  }, [userId, loadedUserId, loadIncomingFriendRequests, loadOutgoingFriendRequests, loadFriends]);

  useEffect(() => {
    if (!userId || !cloudLoaded || loadedUserId !== userId) return;

    const displayName = (settings.displayName ?? "").trim();
    const timer = window.setTimeout(async () => {
      try {
        const { error } = await supabase
          .from("profiles")
          .update({ display_name: displayName || null })
          .eq("id", userId);

        if (error) console.warn("Could not sync Stack display name to profiles.display_name", error);
      } catch (e) {
        console.warn("Could not sync Stack display name to profiles.display_name", e);
      }
    }, 600);

    return () => window.clearTimeout(timer);
  }, [userId, cloudLoaded, loadedUserId, settings.displayName]);

  const resetAccountState = useCallback(() => {
    loadGenerationRef.current += 1;
    loadedUserIdRef.current = null;
    confirmedUserIdRef.current = null;
    lastPersistedFingerprintRef.current = "";
    currentDraftFingerprintRef.current = "";
    cloudDirtyRef.current = false;
    savePendingCountRef.current = 0;
    persistQueueRef.current = Promise.resolve();
    setLoadedUserId(null);
    setHasSessionDisplayCache(false);
    setPendingStackBackup(null);
    setEditUndo(null);pendingEdit.current=null;
    setItems([]);
    setFeedbackEntries([]);
    setFriendsList([]);
    setIncomingRequests([]);
    setOutgoingRequests([]);
    setFriendActivityRows([]);
    setSelectedFriendProfileId(null);
    setSelectedFriendIds([]);
    setSettings({ ...DEFAULT_SETTINGS, colorTheme: "midnight" });
    setBoardView(true);
    setQuery("");
    setTagFilter("all");
    setFavoriteOnly(false);
    setForm({
      title: "",
      type: "movie",
      status: DEFAULT_SETTINGS.defaultAddStatus,
      tags: [],
      inTheaters: false,
      notes: "",
      dateFinished: "",
      posterUrl: "",
      posterOverrideUrl: "",
      runtime: undefined,
      rewatchCount: 0,
      rating: undefined,
      tmdbId: undefined,
      tmdbType: undefined,
      igdbId: undefined,
      anilistId: undefined,
      anilistType: undefined,
      progressCur: undefined,
      progressTotal: undefined,
      hoursPlayed: undefined,
    });
    setAutoTags([]);
    setManualTags([]);
    setRatingText("");
    setProgressCurText("");
    setProgressTotalText("");
    setIsRewatch(false);
    setRewatchText("0");
    setUndoState(null);
    setCloudExtraData({});
    setAdminOverview(null);
    setSelectedAdminMemberId(null);
    setCloudLoaded(false);
    setDisplayPreferencesReady(false);
  }, []);

  const beginVerifiedAccountLoad = useCallback(
    (uidStr: string) => {
      if (activeAuthUserRef.current !== uidStr) {
        setSaveStatus("Account confirmation no longer matches the active session.");
        return;
      }

      confirmedUserIdRef.current = uidStr;
      saveLocalActiveUserId(uidStr);
      saveSessionConfirmedUserId(uidStr);
      setPendingAuthUser(null);

      const sessionDisplayCache = loadSessionDisplayCache(uidStr);
      if (sessionDisplayCache) {
        applyLoadedSettings(sessionDisplayCache.settings, uidStr);
        setItems(sessionDisplayCache.items);
        setFeedbackEntries(sessionDisplayCache.feedback ?? []);
        setCloudExtraData(sessionDisplayCache.cloudExtraData ?? {});
        setHasSessionDisplayCache(true);
      } else {
        setHasSessionDisplayCache(false);
      }

      const savedTheme = loadLocalColorTheme(uidStr);
      const savedBackground = loadLocalBackgroundImage(uidStr);
      const savedBanner = loadLocalBannerImage(uidStr);
      const savedLibraryStyle = loadLocalLibraryStyle(uidStr);
      const savedCornerStyle = loadLocalCornerStyle(uidStr);
      if (savedCornerStyle) document.documentElement.dataset.stackCornerStyle = savedCornerStyle;

      applyStackThemeToDocument(savedTheme);
      applyStackBackgroundToDocument(savedBackground);
      applyStackBannerToDocument(savedBanner);

      setSettings((prev) => ({
        ...prev,
        colorTheme: savedTheme,
        backgroundImageUrl: savedBackground,
        bannerImageUrl: savedBanner,
        libraryStyle: savedLibraryStyle ?? prev.libraryStyle,
        cornerStyle: savedCornerStyle ?? prev.cornerStyle,
      }));

      try {
        const savedBoard = localStorage.getItem(scopedLocalKey(LOCAL_BOARD_VIEW_KEY, uidStr));
        if (savedBoard !== null) setBoardView(savedBoard === "1" || savedBoard === "true");
      } catch {}

      void loadCloud(uidStr);
    },
    [loadCloud, applyLoadedSettings]
  );

  const handleAuthenticatedUser = useCallback(
    (authUser: { id: string; email?: string | null } | null) => {
      const nextUid = authUser?.id ?? null;
      const nextEmail = String(authUser?.email ?? "");

      if (activeAuthUserRef.current === nextUid) {
        setAuthEmail(nextEmail);
        return;
      }

      const rememberedUid = loadLocalActiveUserId();
      const sessionConfirmedUid = loadSessionConfirmedUserId();
      activeAuthUserRef.current = nextUid;
      resetAccountState();
      setUserId(nextUid);
      setAuthEmail(nextEmail);

      if (!nextUid) {
        saveLocalActiveUserId(null);
        saveSessionConfirmedUserId(null);
        setPendingAuthUser(null);
        setSaveStatus("Signed out");
        return;
      }

      // Only reuse confirmation for the current Supabase account. A different
      // remembered account takes precedence over stale per-tab state.
      const confirmedUid = rememberedUid || sessionConfirmedUid;
      if (confirmedUid !== nextUid) {
        setPendingAuthUser({
          id: nextUid,
          email: nextEmail,
          reason:
            rememberedUid && rememberedUid !== nextUid
              ? "account-changed"
              : "first-confirmation",
        });
        setSaveStatus(
          rememberedUid && rememberedUid !== nextUid
            ? "Account change detected. Confirm before loading data."
            : "Confirm this Stack account before loading data."
        );
        return;
      }

      beginVerifiedAccountLoad(nextUid);
    },
    [beginVerifiedAccountLoad, resetAccountState]
  );

  useEffect(() => {
    let mounted = true;

    let receivedSession = false;
    supabase.auth.getUser().then(({ data }) => {
      if (!mounted || receivedSession) return;
      handleAuthenticatedUser(data.user ? { id: data.user.id, email: data.user.email } : null);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_evt, session) => {
      if (!mounted) return;
      receivedSession = true;
      const user = session?.user ?? null;
      handleAuthenticatedUser(user ? { id: user.id, email: user.email } : null);
    });

    return () => {
      mounted = false;
      sub?.subscription?.unsubscribe();
    };
  }, [handleAuthenticatedUser]);

  useEffect(() => {
    if (!userId || !cloudLoaded || loadedUserId !== userId) return;

    const reloadFromCloud = () => { void checkVersion().catch(() => {}); };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") reloadFromCloud();
    };

    // Check only the account version while visible; never pull over a draft.
    let checking = false;
    let disposed = false;
    const checkVersion = async () => {
      if (checking || disposed || document.visibilityState !== "visible" ||
          activeAuthUserRef.current !== userId || savePendingCountRef.current > 0) return;
      const version = versionRef.current;
      if (!version || version.user !== userId) return;
      checking = true;
      try {
        const { data, error } = await supabase.from("media_items")
          .select("updated_at").eq("user_id", userId)
          .abortSignal(AbortSignal.timeout(12000)).maybeSingle();
        if (disposed || error || !data || versionRef.current !== version ||
            activeAuthUserRef.current !== userId || savePendingCountRef.current > 0) return;
        if (data.updated_at === version.stamp) return;
        if (cloudDirtyRef.current) {
          setSaveStatus("Changes detected on another device. Export your local edits before reloading.");
        } else {
          await loadCloud(userId, { background: true });
        }
      } finally { checking = false; }
    };
    const interval = window.setInterval(() => { void checkVersion().catch(() => {}); }, 60000);
    window.addEventListener("online",reloadFromCloud);
    window.addEventListener("focus", reloadFromCloud);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      disposed = true;
      window.clearInterval(interval);
      window.removeEventListener("online",reloadFromCloud);
      window.removeEventListener("focus", reloadFromCloud);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [userId, cloudLoaded, loadedUserId, loadCloud]);

  useEffect(() => {
    if (userId && cloudLoaded && loadedUserId === userId) {
      const fingerprint = persistenceFingerprint(items, settings, feedbackEntries);
      currentDraftFingerprintRef.current = fingerprint;
      cloudDirtyRef.current = fingerprint !== lastPersistedFingerprintRef.current;
    }
  }, [userId, loadedUserId, cloudLoaded, items, settings, feedbackEntries]);

  useEffect(() => {
    if (
      !userId ||
      !cloudLoaded ||
      loadedUserId !== userId ||
      confirmedUserIdRef.current !== userId ||
      activeAuthUserRef.current !== userId
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      void saveCloud(userId, items, settings, feedbackEntries);
    }, 450);
    const retry=()=>{
      if(cloudDirtyRef.current&&!savePendingCountRef.current&&activeAuthUserRef.current===userId)
        void saveCloud(userId,items,settings,feedbackEntries);
    };
    window.addEventListener("online",retry);
    return () => {window.clearTimeout(timer);window.removeEventListener("online",retry)};
  }, [items, settings, feedbackEntries, userId, cloudLoaded, loadedUserId, saveCloud]);

  /* ================= ACTIONS ================= */

  function sameTitle(a:MediaItem,b:MediaItem){
    if(a.type!==b.type)return false;
    const left=a.tmdbId||a.igdbId||a.anilistId||a.bookKey;
    const right=b.tmdbId||b.igdbId||b.anilistId||b.bookKey;
    return left&&right?left===right:a.title.trim().toLowerCase()===b.title.trim().toLowerCase();
  }

  const [adding,setAdding]=useState(false);
  const selection=useRef(0);
  const [applying,setApplying]=useState(false);
  async function premiere(i:MediaItem){
    if(i.releaseDate)return i.releaseDate;
    if(i.tmdbId&&i.tmdbType){
      const d=await tmdbDetails(i.tmdbId,i.tmdbType);
      return d.first_air_date||d.release_date;
    }
    if(i.type==="anime"&&i.anilistId)return (await anilistDetails(i.anilistId,"ANIME")).releaseDate;
    if(i.type==="tv"&&autoAutofill){
      const same=(await tmdbSearch(i.title,"tv")).results?.filter(r=>r.name?.trim().toLowerCase()===i.title.trim().toLowerCase());
      if(same?.length===1)return same[0].first_air_date;
    }
  }
  async function addItem(e: React.SyntheticEvent) {
    e.preventDefault();
    if (!form.title?.trim()||adding||applying) return;

    const status = (form.status as Status) ?? "planned";

    const manualDate = (form.dateFinished || "").trim();
    const autoDate = status === "completed" ? todayYMD() : "";
    const finalDate = manualDate || autoDate || undefined;

    const ratingNum = ratingText.trim() === "" ? undefined : Number(ratingText);
    const rating =
      typeof ratingNum === "number" && Number.isFinite(ratingNum)
        ? clamp(ratingNum, 0, 10)
        : undefined;

    const rewatchCount = isRewatch
      ? Math.max(1, Math.floor(Number(rewatchText.trim() || "1") || 1))
      : 0;

    const pc =
      progressCurText.trim() === "" ? undefined : Math.max(0, Number(progressCurText) || 0);
    const pt =
      progressTotalText.trim() === "" ? undefined : Math.max(0, Number(progressTotalText) || 0);

    const inferredTotal =
      (form.type as MediaType) === "movie" ? (typeof pt === "number" ? pt : 1) : pt;
    const inferredCur =
      typeof pc === "number"
        ? pc
        : status === "completed" && typeof inferredTotal === "number"
        ? inferredTotal
        : undefined;

    const tags = uniqTags([...(autoTags ?? []), ...(manualTags ?? [])]);

    const item: MediaItem = {
      id: uid(),
      title: String(form.title).trim(),
      type: form.type as MediaType,
      status,
      inTheaters: !!form.inTheaters,
      dateFinished: finalDate, releaseDate:form.releaseDate,bookKey:form.bookKey,
      posterUrl: (form.posterUrl || "").trim() || undefined,
      posterOverrideUrl: (form.posterOverrideUrl || "").trim() || undefined,
      runtime: typeof form.runtime === "number" ? form.runtime : undefined,
      notes: (form.notes || "").trim() || undefined,
      tags,
      rewatchCount,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      rating,
      favorite: false,
      isPrivate: false,
      withFriendIds: selectedFriendIds.length ? selectedFriendIds : undefined,
      tmdbId: typeof form.tmdbId === "number" ? form.tmdbId : undefined,
      tmdbType: form.tmdbType === "movie" || form.tmdbType === "tv" ? form.tmdbType : undefined,
      igdbId: typeof form.igdbId === "number" ? form.igdbId : undefined,
      anilistId: typeof form.anilistId === "number" ? form.anilistId : undefined,
      anilistType:
        form.anilistType === "ANIME" || form.anilistType === "MANGA"
          ? form.anilistType
          : undefined,
      progressCur: typeof inferredCur === "number" ? inferredCur : undefined,
      progressTotal: typeof inferredTotal === "number" ? inferredTotal : undefined,
      hoursPlayed: typeof form.hoursPlayed === "number" ? form.hoursPlayed : undefined,
    };

    const matches=items.filter(i=>sameTitle(i,item));
    const planned=matches.find(i=>i.status==="planned");
    const prior=matches.find(i=>i.status==="completed");
    item.releaseDate ||= matches.find(i=>i.releaseDate)?.releaseDate;
    if(!item.releaseDate&&finalDate&&item.type==="tv"&&autoAutofill){
      setAdding(true);
      try{item.releaseDate=await premiere(item)}catch{if(item.tmdbId){notify("Release check failed. Please retry.");return}}
      finally{setAdding(false)}
      if(formRef.current!==form||userId!==activeAuthUserRef.current)return;
    }
    if(item.releaseDate && isKnownFinishDate(finalDate) && finalDate! < item.releaseDate){
      notify("Choose a date on or after "+item.releaseDate);return;
    }
    if(status==="planned"&&matches.length){notify("Already in your library");return}
    if(prior&&status==="completed"){
      item.rewatchCount=Math.max(1,item.rewatchCount||0);
      item.isPrivate=prior.isPrivate;
    }
    if(planned){
      const updated={...planned,...Object.fromEntries(Object.entries(item).filter(([,v])=>v!==undefined)),
        id:planned.id,createdAt:planned.createdAt,isPrivate:planned.isPrivate||item.isPrivate,favorite:planned.favorite,
        tags:uniqTags([...(planned.tags||[]),...tags]),notes:[planned.notes,item.notes].filter(Boolean).join("\n\n")};
      setItems(prev=>prev.map(i=>i.id===planned.id?completeProgress(updated):i));
    }else setItems((p) => [completeProgress(item), ...p]);
    notify((prior&&status==="completed"?terms(item.type).again+" logged":planned?"Updated planned entry":"Added to Stack")+" · "+item.title);

    setAutofillStatus("");
    setSuggestions([]);
    setShowSuggest(false);
    setGhostTitle("");
    setActiveSuggestIdx(0);

    setForm((prev) => ({
      title: "",
      type: prev.type ?? "movie",
      status: settings.defaultAddStatus ?? DEFAULT_SETTINGS.defaultAddStatus,
      tags: [],
      inTheaters: false,
      notes: "",
      dateFinished: "",
      posterUrl: "",
      posterOverrideUrl: "",
      runtime: undefined,
      rewatchCount: 0,
      rating: undefined,
      tmdbId: undefined,
      tmdbType: undefined,
      igdbId: undefined,
      anilistId: undefined,
      anilistType: undefined,
      progressCur: undefined,
      progressTotal: undefined,
      hoursPlayed: undefined,
    }));

    setAutoTags([]);
    setManualTags([]);
    setRatingText("");
    setIsRewatch(false);
    setRewatchText("0");
    setProgressCurText("");
    setProgressTotalText("");
    setSelectedFriendIds([]);
  }

  function removeItem(id: string) {
    setEditUndo(null);
    setItems((prev) => {
      const idx = prev.findIndex((x) => x.id === id);
      if (idx === -1) return prev;

      const deleted = prev[idx];

      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);

      setUndoState({ item: deleted, index: idx });

      undoTimerRef.current = window.setTimeout(() => {
        setUndoState(null);
        undoTimerRef.current = null;
      }, 7000);

      return prev.filter((x) => x.id !== id);
    });
  }

  // Keep inferred totals outside the saved library. Fetch sequentially by provider ID.
  const [catalogTotals, setCatalogTotals] = useState(() => new Map<string, number>());
  const catalogRequests = useRef(new Map<string, Promise<number | null | undefined>>());
  useEffect(() => {
    if (!autoAutofill || !cloudLoaded || !userId || loadedUserId !== userId) return;
    let stopped = false;
    async function fillMissing() {
      for (const i of items) {
        if (stopped) return;
        const key = catalogKey(i);
        if (!key || i.status !== "completed" || (i.progressTotalOverride ?? i.progressTotal ?? 0) > 0) continue;
        let request = catalogRequests.current.get(key);
        const freshLookup = !request;
        if (!request) {
          request = lookupTotal(i).catch(() => undefined);
          catalogRequests.current.set(key, request);
        }
        const total = await request;
        if (stopped) return;
        if (typeof total === "number" && Number.isSafeInteger(total) && total > 0) {
          setCatalogTotals(prev => prev.get(key) === total ? prev : new Map(prev).set(key, total));
        }
        if (freshLookup) await new Promise(resolve => setTimeout(resolve, 1200));
      }
    }
    void fillMissing();
    return () => { stopped = true; };
  }, [items, autoAutofill, cloudLoaded, userId, loadedUserId]);

  async function updateItem(id: string, change: ItemChange) {
    const {progressStep, ...fields} = change;
    let patch: Partial<MediaItem> = fields;
    const old=items.find(i=>i.id===id);
    if(!old)return;
    const next={...old,...patch};
    const date=isKnownFinishDate(next.dateFinished)?next.dateFinished:next.status==="completed"?todayYMD():"";
    if(!next.releaseDate&&(next.tmdbId||next.type==="tv"||next.type==="anime")&&date&&(old.dateFinished!==next.dateFinished||old.status!==next.status)){
      try{
        const info=await premiere(next);
        if(activeAuthUserRef.current!==userId)return;
        next.releaseDate=info;
        patch={...patch,releaseDate:next.releaseDate};
      }catch{notify("Could not verify release date. Retry the edit.");return}
    }
    if(next.releaseDate&&date&&date<next.releaseDate&&(next.dateFinished!==old.dateFinished||next.status!==old.status)){
      notify("Not saved. Earliest date is "+next.releaseDate);return;
    }
    if(old.status!=="completed"&&next.status==="completed"&&items.some(i=>i.status==="completed"&&sameTitle(i,next)))
      patch={...patch,rewatchCount:Math.max(1,next.rewatchCount||0)};
    const nowIso = new Date().toISOString();

    if(userId && !progressStep && !undoState)pendingEdit.current={user:userId,id,stamp:nowIso};
    if(progressStep===1 && old.status!=="completed"){
      const {cur,total}=getMovieProgressDefaults(withCatalogTotal(old,catalogTotals));
      if(total && (cur??0)+1===total && (!old.releaseDate || old.releaseDate<=todayYMD()))notify("✓ Completed · "+old.title);
    }
    if(!progressStep)notify(next.status==="completed"&&old.status!=="completed"?"✓ Completed · "+old.title:"Updated · "+old.title);
    setItems((prev) =>
      prev.map((x) => {
        if (x.id !== id) return x;

        const merged: MediaItem = { ...x, ...patch, updatedAt: nowIso };

        const hadCompleted = x.status === "completed";
        const before = displayProgress(x, catalogTotals);
        const {cur: shown, total: limit} = getMovieProgressDefaults(before);
        const writeCount = (value: number) => {
          merged.progressCur = value;
          if (merged.progressCurOverride != null) merged.progressCurOverride = value;
        };
        if (progressStep && x.type !== "game") {
          const count = shown ?? 0;
          const target = Math.max(0, count + progressStep);
          if (target === count || (progressStep > 0 && limit && count >= limit)) return x;
          writeCount(target);
          if (hadCompleted && progressStep < 0) merged.status = "in_progress";
        } else if (hadCompleted && merged.status === "in_progress" && x.type !== "game") {
          const current = merged.progressCurOverride ?? merged.progressCur ?? 0;
          const bound = x.type === "movie" ? 1 : (merged.progressTotalOverride ?? merged.progressTotal) || limit;
          if (bound && current >= bound) writeCount(0);
        }
        const nowCompleted = merged.status === "completed";
        const statusExplicit = patch.status !== undefined || (hadCompleted && progressStep === -1);

        if (!hadCompleted && nowCompleted && !isKnownFinishDate(merged.dateFinished)) {
          merged.dateFinished = todayYMD();
        }

        const progressChanged = !!progressStep || ["progressCur", "progressTotal", "progressCurOverride", "progressTotalOverride"]
          .some(key => Object.prototype.hasOwnProperty.call(patch, key));
        const { cur, total } = getMovieProgressDefaults(withCatalogTotal(merged, catalogTotals));
        const totalNum =
          typeof total === "number" && Number.isFinite(total) ? total : undefined;
        const curNum = typeof cur === "number" && Number.isFinite(cur) ? cur : undefined;

        if (
          progressChanged && !statusExplicit && (!merged.releaseDate||merged.releaseDate<=todayYMD()) &&
          merged.status !== "completed" &&
          typeof totalNum === "number" &&
          totalNum > 0 &&
          typeof curNum === "number" &&
          curNum >= totalNum
        ) {
          merged.status = "completed";
          if (!isKnownFinishDate(merged.dateFinished)) merged.dateFinished = todayYMD();
        }

        if (merged.status === "completed" && (!hadCompleted || statusExplicit || progressChanged)) {
          return completeProgress(merged);
        }

        return merged;
      })
    );
  }

  /* ================= DRAG & DROP ================= */

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over) return;

    const itemId = String(active.id);
    const newStatus = String(over.id) as Status;

    if (!["completed", "in_progress", "planned", "dropped"].includes(newStatus)) return;

    const item = items.find((x) => x.id === itemId);
    if (!item) return;
    if (item.status === newStatus) return;

    updateItem(itemId, { status: newStatus });
  }

  /* ================= APPLY SUGGESTION ================= */

  const applySuggestion = useCallback(
    async (s: Suggestion, opts?: { keepManualTags?: boolean }) => {
      const keepManual = opts?.keepManualTags ?? true;

      const getCurrent = () => {
        const { type = "movie", status = "planned" } = formRef.current ?? {};
        return { type: type as MediaType, status: status as Status };
      };

      setAutofillStatus(`Applying: ${s.title}…`);

      setForm((f) => {
        const base = {
          ...f,
          title: s.title, releaseDate:s.releaseDate,bookKey:s.bookKey,
          posterUrl: s.posterUrl || f.posterUrl,
          runtime: s.runtime,
        };

        if (s.provider === "tmdb") {
          return {
            ...base,
            tmdbId: s.tmdbId,
            tmdbType: s.tmdbType,
            igdbId: undefined,
            anilistId: undefined,
            anilistType: undefined,
          };
        }

        if (s.provider === "igdb") {
          return {
            ...base,
            igdbId: s.igdbId,
            tmdbId: undefined,
            tmdbType: undefined,
            anilistId: undefined,
            anilistType: undefined,
          };
        }

        return {
          ...base,
          anilistId: s.anilistId,
          anilistType: s.anilistType,
          tmdbId: undefined,
          tmdbType: undefined,
          igdbId: undefined,
        };
      });

      const newAuto = displayTags(s.tags ?? []);
      setAutoTags(newAuto);
      if (!keepManual) setManualTags([]);

      const { type: currentType, status: currentStatus } = getCurrent();

      if (typeof s.progressTotal === "number" && s.progressTotal > 0) {
        setProgressTotalText((prev) =>
          prev.trim() === "" ? String(s.progressTotal) : prev
        );
        setProgressCurText((prev) => {
          if (prev.trim() !== "") return prev;
          if (currentStatus === "completed") return String(s.progressTotal);
          return prev;
        });
      } else if (currentType === "movie") {
        setProgressTotalText((prev) => (prev.trim() === "" ? "1" : prev));
        if (currentStatus === "completed") {
          setProgressCurText((prev) => (prev.trim() === "" ? "1" : prev));
        }
      }

      setAutofillStatus("Auto-fill complete.");
    },
    [
      setAutofillStatus,
      setForm,
      setAutoTags,
      setManualTags,
      setProgressTotalText,
      setProgressCurText,
    ]
  );

  const closeMatches=useMemo(()=>{
    const q=normTitle(form.title||"");
    if(view!=="add"||q.length<3||q.length>100)return [];
    return items.filter(i=>i.type===form.type && Math.abs(i.title.length-q.length)<8)
      .filter(i=>similarityScore(q,i.title)>=0.83).slice(0,3);
  },[items,form.title,form.type,view]);
  /* ================= AUTO AUTOFILL ================= */

  useEffect(() => {
    if (view!=="add"||!autoAutofill||form.bookKey||form.tmdbId||form.anilistId||form.igdbId) return;
    const title = (form.title || "").trim();
    const type = form.type as MediaType;

    if (!title || title.length < 2) {
      setSuggestions([]);
      setGhostTitle("");
      setShowSuggest(false);
      setActiveSuggestIdx(0);
      return;
    }

    let cancelled = false;
    const controller=new AbortController();
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]);
    const key = `${type}:${title.toLowerCase()}`;
    lastAutofillKey.current = key;

    if (autofillTimer.current) window.clearTimeout(autofillTimer.current);

    autofillTimer.current = window.setTimeout(async () => {
      try {
        setAutofillStatus("Searching…");
        if (cancelled || lastAutofillKey.current !== key) return;

        const pushSuggestions = async (list: Suggestion[]) => {
          if (cancelled || lastAutofillKey.current !== key) return;
          const q = title;
          const scored = list
            .map((x) => ({ x, score: Math.max(...[x.title,...(x.aliases||[])].map(t=>similarityScore(q,t))) }))
            .sort((a, b) => b.score - a.score);

          const top = scored.map((sug) => sug.x).slice(0, 7);
          setSuggestions(top);
          setShowSuggest(true);
          setActiveSuggestIdx(0);

          const top1 = scored[0];
          const bestScore = top1?.score ?? 0;
          const best = top1?.x;

          const qNorm = normTitle(q);
          const bNorm = best ? normTitle(best.title) : "";
          const isCompletion = !!best && bNorm.startsWith(qNorm) && qNorm.length >= 2;
          setGhostTitle(isCompletion ? best!.title : "");

          setAutofillStatus(
            best ? "Choose a match or keep your title." : "No match found."
          );
        };

        if(type==="book"){
          const res=await fetch("https://openlibrary.org/search.json?limit=12&fields=key,title,author_name,cover_i,first_publish_year,number_of_pages_median,subject&title="+encodeURIComponent(title),{signal});
          if(!res.ok)throw Error("Book search unavailable");
          const data=await res.json();
          await pushSuggestions(data.docs.map((b:{key:string;title:string;author_name?:string[];first_publish_year?:number;cover_i?:number;subject?:string[];number_of_pages_median?:number})=>({
            provider:"openlibrary",key:b.key,bookKey:b.key,title:b.title,subtitle:[b.author_name?.[0],b.first_publish_year].filter(Boolean).join(" · "),
            posterUrl:b.cover_i?"https://covers.openlibrary.org/b/id/"+b.cover_i+"-L.jpg":undefined,tags:b.subject?.slice(0,5),progressTotal:b.number_of_pages_median
          })));return;
        }
        if (type === "movie" || type === "tv") {
          const tmdbType: "movie" | "tv" = type;
          const s = await tmdbSearch(title, tmdbType,signal);
          const results = (s?.results ?? []).slice(0, 25);

          if (cancelled) return;
          if (!results.length) {
            setSuggestions([]);
            setGhostTitle("");
            setShowSuggest(false);
            setAutofillStatus("No match found on TMDB.");
            return;
          }

          const list: Suggestion[] = results.map((r) => {
            const t = (r.title || r.name || "").trim();

            const posterUrl = (r as any).poster_path
              ? `https://image.tmdb.org/t/p/w342${(r as any).poster_path}`
              : undefined;

            return {
              key: `tmdb:${tmdbType}:${r.id}`,releaseDate:r.first_air_date||r.release_date,
              provider: "tmdb",
              title: t,aliases:[r.original_title||r.original_name||""],
              subtitle:
                tmdbType === "movie"
                  ? r.release_date
                    ? r.release_date.slice(0, 4)
                    : ""
                  : r.first_air_date
                  ? r.first_air_date.slice(0, 4)
                  : "",
              posterUrl,
              tmdbId: r.id,
              tmdbType,
            };
          });

          await pushSuggestions(list);
          return;
        }

        if (type === "game") {
          const res = await fetch(
            `/api/igdb/search?q=${encodeURIComponent(title)}&limit=7`,
            { signal,method: "GET" }
          );
          const json = (await res.json()) as IgdbSearchResponse;

          if(cancelled)return;
          if (!res.ok) {
            setAutofillStatus(`IGDB error: ${json.error || "Search failed"}`);
            setSuggestions([]);
            setGhostTitle("");
            setShowSuggest(false);
            return;
          }

          const results = (json.results ?? []).slice(0, 25);
          if (cancelled) return;
          if (!results.length) {
            setSuggestions([]);
            setGhostTitle("");
            setShowSuggest(false);
            setAutofillStatus("No match found on IGDB.");
            return;
          }

          const list: Suggestion[] = results.map((r) => ({
            key: `igdb:${r.id}`,
            provider: "igdb",
            title: r.name,
            posterUrl: r.coverUrl,
            tags: r.genres,
            igdbId: r.id,
          }));

          await pushSuggestions(list);
          return;
        }

        if (type === "anime" || type === "manga") {
          const anilistType = type === "manga" ? "MANGA" : "ANIME";
          const res = await fetch(
            `/api/anilist/search?q=${encodeURIComponent(title)}&limit=7&type=${anilistType}`,
            {
              signal,method: "GET",
            }
          );
          const json = (await res.json()) as AnilistSearchResponse;

          if(cancelled)return;
          if (!res.ok) {
            setAutofillStatus(`AniList error: ${json.error || "Search failed"}`);
            setSuggestions([]);
            setGhostTitle("");
            setShowSuggest(false);
            return;
          }

          const results = (json.results ?? []).slice(0, 25);
          if (cancelled) return;
          if (!results.length) {
            setSuggestions([]);
            setGhostTitle("");
            setShowSuggest(false);
            setAutofillStatus("No match found on AniList.");
            return;
          }

          const list: Suggestion[] = results.map((r) => ({
            key: `anilist:${anilistType}:${r.id}`,releaseDate:r.date,
            provider: "anilist",
            title: r.title,aliases:r.aliases,
            posterUrl: r.coverUrl,
            tags: r.genres,
            anilistId: r.id,
            anilistType,
          }));

          await pushSuggestions(list);
          return;
        }

        setAutofillStatus("");
      } catch (e: unknown) {
          if (cancelled) return;
        const msg = e instanceof Error ? e.message : "Unknown error";
        setAutofillStatus("Search unavailable. Enter a title manually or retry.");
      }
    }, 450);

    return () => {
      cancelled = true;controller.abort();
      if (autofillTimer.current) window.clearTimeout(autofillTimer.current);
    };
  }, [view, form.title, form.type, autoAutofill,form.bookKey,form.tmdbId,form.anilistId,form.igdbId]);

  const selectSuggestion = useCallback(
    async (s: Suggestion) => {
      const token=++selection.current;setApplying(true);
      try {
        setShowSuggest(false);
        setGhostTitle("");
        setAutofillStatus(`Loading details for: ${s.title}…`);

        if (
          s.provider === "tmdb" &&
          s.tmdbId &&
          (s.tmdbType === "movie" || s.tmdbType === "tv")
        ) {
          const d = await tmdbDetails(s.tmdbId, s.tmdbType);

          const posterUrl = d.poster_path
            ? `https://image.tmdb.org/t/p/w500${d.poster_path}`
            : undefined;
          const tags = (d.genres ?? []).map((g) => g.name);

          let progressTotal: number | undefined;
          if (s.tmdbType === "movie") progressTotal = 1;
          if (
            s.tmdbType === "tv" &&
            typeof d.number_of_episodes === "number" &&
            d.number_of_episodes > 0
          ) {
            progressTotal = d.number_of_episodes;
          }

          if(token!==selection.current)return;
          await applySuggestion(
            {
              ...s,
              releaseDate:s.releaseDate||d.first_air_date||d.release_date,posterUrl,
              tags: tags.length ? tags : s.tags,
              runtime: d.runtime ?? d.episode_run_time?.[0] ?? undefined,
              progressTotal,
            },
            { keepManualTags: true }
          );
          return;
        }

        if (
          s.provider === "anilist" &&
          s.anilistId &&
          (s.anilistType === "ANIME" || s.anilistType === "MANGA")
        ) {
          const d = await anilistDetails(s.anilistId, s.anilistType);
          const tags = d.genres?.length ? d.genres : s.tags;

          let progressTotal: number | undefined;
          if (
            s.anilistType === "ANIME" &&
            typeof d.episodes === "number" &&
            d.episodes > 0
          )
            progressTotal = d.episodes;
          if (s.anilistType === "MANGA") {
            if (typeof d.chapters === "number" && d.chapters > 0)
              progressTotal = d.chapters;
            else if (typeof d.volumes === "number" && d.volumes > 0)
              progressTotal = d.volumes;
          }

          if(token!==selection.current)return;
          await applySuggestion(
            {
              ...s,
              releaseDate:s.releaseDate||d.releaseDate,posterUrl: d.coverUrl || s.posterUrl,
              tags,
              progressTotal,
              runtime: typeof d.duration === "number" ? d.duration : undefined,
            },
            { keepManualTags: true }
          );
          return;
        }

        if (s.provider === "igdb") {
          if(token!==selection.current)return;
          await applySuggestion(
            {
              ...s,
              tags: s.tags,
              posterUrl: s.posterUrl,
              progressTotal: undefined,
            },
            { keepManualTags: true }
          );
          return;
        }

        await applySuggestion(s, { keepManualTags: true });
      } catch (e: unknown) {
        if(token!==selection.current)return;
        await applySuggestion(s,{keepManualTags:true});
        setAutofillStatus("Title selected. Some details unavailable.");
      }finally{if(token===selection.current)setApplying(false)}
    },
    [applySuggestion]
  );

  useEffect(() => {
    if (!settings.soundEffects) return;
    if (typeof window === "undefined") return;

    let lastHover = 0;

    const isInteractive = (target: EventTarget | null) =>
      target instanceof Element &&
      !!target.closest('button,a,[role="button"],select,input,textarea');

    const onMouseOver = (e: MouseEvent) => {
      if (!isInteractive(e.target)) return;
      const now = Date.now();
      if (now - lastHover < 120) return;
      lastHover = now;
      playStackSoundEffect("hover", settings.soundVolume ?? 1);
    };

    const onClick = (e: MouseEvent) => {
      if (!isInteractive(e.target)) return;
      playStackSoundEffect("click", settings.soundVolume ?? 1);
    };

    document.addEventListener("mouseover", onMouseOver, true);
    document.addEventListener("click", onClick, true);

    return () => {
      document.removeEventListener("mouseover", onMouseOver, true);
      document.removeEventListener("click", onClick, true);
    };
  }, [settings.soundEffects, settings.soundVolume]);

  const addDiscoverItem = useCallback((card: Result) => {
    const now = new Date().toISOString();
    const item: MediaItem = {
      id: uid(),
      title: card.title,releaseDate:card.date,
      type: card.type,
      status: "planned",
      tags: displayTags(card.tags ?? []),
      createdAt: now,
      updatedAt: now,
      posterUrl: card.posterUrl,
      tmdbId: card.type==="movie"||card.type==="tv"?card.id:undefined,
      tmdbType:card.type==="movie"||card.type==="tv"?card.type:undefined,
      igdbId:card.type==="game"&&card.id?card.id:undefined, bookKey:card.bookKey,
      anilistId:card.type==="anime"||card.type==="manga"?card.id:undefined,
      anilistType:card.type==="anime"?"ANIME":card.type==="manga"?"MANGA":undefined,
      favorite: false,
      isPrivate: false,
      rewatchCount: 0,
    };

    if(items.some(i=>sameTitle(i,item))){notify("Already in your library");return}
    setItems(prev=>prev.some(i=>sameTitle(i,item))?prev:[item,...prev]);
    notify(`Added ${card.title} to Planned.`);
  }, [items]);

  const submitFeedback = useCallback(
    (e: React.SyntheticEvent) => {
      e.preventDefault();
      const message = feedbackText.trim();
      if (!message) return;

      const entry: FeedbackEntry = {
        id: uid(),
        type: feedbackType,
        message,
        createdAt: new Date().toISOString(),
        status: "new",
      };

      setFeedbackEntries((prev) => [entry, ...prev]);notify("Feedback added");
      setFeedbackText("");
    },
    [feedbackText, feedbackType]
  );

  const loadAdminFeedback = useCallback(async () => {
    if (!userId || !STACK_ADMIN_USER_IDS.includes(userId)) return;

    try {
      setAdminFeedbackStatus("Loading all feedback…");

      const { data, error } = await supabase.rpc("stack_feedback_v1");

      if (error) {
        console.error(error);
        setAdminFeedbackStatus("Admin feedback is unavailable with the current sharing rules.");
        return;
      }

      const rows: AdminFeedbackEntry[] = [];

      for (const row of (data ?? []) as Array<{ user_id: string; data: any }>) {
        const rowSettings = normalizeSettings(row?.data?.settings);
        const userLabel =
          rowSettings.displayName?.trim() || rowSettings.usernameTag?.trim() || row.user_id;
        const entries = parseFeedbackEntries(row?.data?.feedback);

        for (const entry of entries) {
          rows.push({
            ...entry,
            userId: row.user_id,
            userLabel,
          });
        }
      }

      rows.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      setAdminFeedbackRows(rows);
      setAdminFeedbackStatus(
        rows.length
          ? `Loaded ${rows.length} feedback item${rows.length === 1 ? "" : "s"}.`
          : "No feedback submitted yet."
      );
    } catch {
      setAdminFeedbackStatus("Admin feedback is unavailable right now.");
    }
  }, [userId]);

  const loadAdminOverview = useCallback(async () => {
    if (!userId || !STACK_ADMIN_USER_IDS.includes(userId)) return;

    try {
      setAdminOverviewStatus("Loading member monitoring data…");
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;

      if (!accessToken) {
        setAdminOverviewStatus("Your session expired. Log in again to open the owner dashboard.");
        return;
      }

      const {data:summary,error:summaryError}=await supabase.rpc("stack_owner_summary_v1");
      let json=summary as AdminOverviewResponse;
      if(summaryError||!summary){
        const response=await fetch("/api/admin/overview",{headers:{Authorization:"Bearer "+accessToken},cache:"no-store",signal:AbortSignal.timeout(15000)});
        if(!response.ok)throw Error("Owner dashboard unavailable. Refresh to retry.");
        json=await response.json();
      }
      setAdminOverview(json);
      setAdminOverviewStatus(`Updated ${new Date(json.generatedAt).toLocaleTimeString()}.`);
      setSelectedAdminMemberId((current) =>
        current && json.members.some((member) => member.id === current)
          ? current
          : json.members[0]?.id ?? null
      );
    } catch (error) {
      console.error(error);
      setAdminOverviewStatus(
        error instanceof Error ? error.message : "Could not load owner dashboard."
      );
    }
  }, [userId]);

  const adminMembers = useMemo(() => adminOverview?.members ?? [], [adminOverview]);

  const selectedAdminMember = useMemo(() => {
    if (!selectedAdminMemberId) return null;
    return (adminOverview?.members ?? []).find((member) => member.id === selectedAdminMemberId) ?? null;
  }, [adminOverview, selectedAdminMemberId]);

  const [resolved,setResolved]=useState<string[]>([]);
  const [unread,showResolved]=useState<string[]>([]);
  useEffect(()=>{
    setResolved([]);
    if(!userId||userId!==loadedUserId)return;
    let live=true;
    async function refresh(){
      const {data}=await supabase.from("stack_resolutions").select("user_id,feedback_id");
      if(live&&data)setResolved(data.map(r=>r.user_id+":"+r.feedback_id));
    }
    void refresh();const timer=setInterval(refresh,60000);
    window.addEventListener("focus",refresh);
    return ()=>{live=false;clearInterval(timer);window.removeEventListener("focus",refresh)};
  },[userId,loadedUserId]);
  async function resolveIssue(f:AdminFeedbackEntry){
    const {error}=await supabase.from("stack_resolutions").insert({user_id:f.userId,feedback_id:f.id});
    if(error&&error.code!=="23505"){notify("Resolution failed. Retry.");return}
    setResolved(old=>[...old,f.userId+":"+f.id]);notify("Marked resolved");
  }
  const solved=feedbackEntries.filter(f=>resolved.includes(userId+":"+f.id));
  const solvedKey=JSON.stringify(solved.map(f=>f.id));
  useEffect(()=>{
    const ids=JSON.parse(solvedKey) as string[];
    showResolved(ids.filter(id=>{try{return !localStorage.getItem("resolved:"+userId+":"+id)}catch{return true}}));
  },[solvedKey,userId]);
  const report=solved.find(f=>unread.includes(f.id));
  function openReport(){
    for(const id of unread){try{localStorage.setItem("resolved:"+userId+":"+id,"1")}catch{}}
    showResolved([]);window.history.pushState(null,"","/feedback");window.scrollTo(0,0)
  }
  const filteredAdminFeedbackRows = useMemo(() => {
    return adminFeedbackRows.map(entry=>resolved.includes(entry.userId+":"+entry.id)?{...entry,status:"done" as const}:entry).filter((entry) => {
      if (adminHideDone && entry.status === "done") return false;
      if (adminFeedbackFilter === "all") return true;
      if (adminFeedbackFilter === "suggestion" || adminFeedbackFilter === "problem")
        return entry.type === adminFeedbackFilter;
      return (entry.status ?? "new") === adminFeedbackFilter;
    });
  }, [adminFeedbackRows, adminFeedbackFilter, adminHideDone,resolved]);

  // Only the separate resolution table is writable here.
  // Cross-user media JSON is never rewritten from an admin client view.

  useEffect(() => {
    if (view === "feedback" && isAdminUser) loadAdminFeedback();
  }, [view, isAdminUser, loadAdminFeedback]);

  useEffect(() => {
    if (view === "settings" && settingsTab === "admin" && isAdminUser && !adminOverview) {
      void loadAdminOverview();
    }
  }, [view, settingsTab, isAdminUser, adminOverview, loadAdminOverview]);

  const activityRequest = useRef<AbortController | null>(null);
  const loadFriendActivity = useCallback(async () => {
    activityRequest.current?.abort();
    const controller = new AbortController();
    activityRequest.current = controller;
    const requestingUserId = activeAuthUserRef.current;
    if (!requestingUserId || loadedUserIdRef.current !== requestingUserId) return;

    if (!friendsList.length) {
      setFriendActivityRows([]);
      setFriendActivityStatus("No friends yet.");
      return;
    }

    try {
      setFriendActivityStatus("Loading friend activity…");
      const { data, error } = await supabase.rpc("stack_visible_friends_v1")
        .abortSignal(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
      if (controller.signal.aborted || activeAuthUserRef.current !== requestingUserId) return;

      if (error) {
        console.error(error);
        setFriendActivityStatus("Friend activity is unavailable with the current sharing rules.");
        return;
      }

      if (activeAuthUserRef.current !== requestingUserId) return;
      setFriendActivityRows((data ?? []) as Array<{ user_id: string; data: any }>);
      setFriendActivityStatus(data?.length ? "Loaded." : "No friend activity found yet.");
    } catch {
      if (!controller.signal.aborted && activeAuthUserRef.current === requestingUserId) setFriendActivityStatus("Friend activity is unavailable right now.");
    }
  }, [friendsList]);

  const refreshFriendsPage = useCallback(async () => {
    if (!userId || friendsRefreshing) return;

    try {
      setFriendsRefreshing(true);

      await Promise.all([
        loadIncomingFriendRequests(userId),
        loadOutgoingFriendRequests(userId),
        loadFriends(userId),
      ]);

      setFriendStatus("Friends are up to date.");
    } catch (e) {
      console.error(e);
      setFriendStatus("Could not refresh friends right now.");
    } finally {
      setFriendsRefreshing(false);
    }
  }, [
    userId,
    friendsRefreshing,
    loadIncomingFriendRequests,
    loadOutgoingFriendRequests,
    loadFriends,
  ]);

  const activityVisible = view === "feed" || view === "friends";
  useEffect(() => {
    if (!activityVisible) return;
    void loadFriendActivity();
    const refresh=()=>{if(!document.hidden && userId && navigator.onLine)void Promise.all([loadFriends(userId),loadIncomingFriendRequests(userId),loadOutgoingFriendRequests(userId)]).catch(()=>setFriendActivityStatus("Refresh failed. Retry."))};
    const timer=setInterval(refresh,60000);
    document.addEventListener("visibilitychange",refresh);
    return () => {clearInterval(timer);document.removeEventListener("visibilitychange",refresh);activityRequest.current?.abort()};
  }, [activityVisible, loadFriendActivity,userId,loadFriends,loadIncomingFriendRequests,loadOutgoingFriendRequests]);

  const activityFeed = useMemo(() => {
    const selfName = settings.displayName?.trim() || settings.usernameTag?.trim() || "You";
    const entries: ActivityEntry[] = [];

    for (const i of items) {
      const date = i.updatedAt ?? i.createdAt;
      entries.push({
        id: `self:${i.id}`,
        actorId: userId ?? "self",
        actorName: selfName,
        itemTitle: i.title,
        itemType: i.type,
        status: i.status,
        date,
        favorite: i.favorite,
      });
    }

    for (const row of friendActivityRows) {
      const actorName = friendsNameById.get(row.user_id) ?? row.user_id;
      const friendItems = Array.isArray(row?.data?.items)
        ? (row.data.items as MediaItem[])
        : [];

      for (const i of friendItems) {
        if (i.isPrivate) continue;
        entries.push({
          id: `friend:${row.user_id}:${i.id}`,
          actorId: row.user_id,
          actorName,
          itemTitle: i.title,
          itemType: i.type,
          status: i.status,
          date: i.updatedAt ?? i.createdAt,
          favorite: i.favorite,
        });
      }
    }

    return entries
      .filter(e => feedScope === "Everyone" || (feedScope === "Friends" ? e.id.startsWith("friend:") : e.id.startsWith("self:")))
      .filter((e) => e.date)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 50);
  }, [
    feedScope,
    items,
    userId,
    settings.displayName,
    settings.usernameTag,
    friendActivityRows,
    friendsNameById,
  ]);

  const friendOnlyActivity = useMemo(() => {
    const entries: ActivityEntry[] = [];

    for (const row of friendActivityRows) {
      const actorName = friendsNameById.get(row.user_id) ?? row.user_id;
      const friendItems = Array.isArray(row?.data?.items)
        ? (row.data.items as MediaItem[])
        : [];

      for (const item of friendItems) {
        if (!item || item.isPrivate) continue;
        entries.push({
          id: `friend-only:${row.user_id}:${item.id}`,
          actorId: row.user_id,
          actorName,
          itemTitle: item.title,
          itemType: item.type,
          status: item.status,
          date: item.updatedAt ?? item.createdAt,
          favorite: item.favorite,
        });
      }
    }

    return entries
      .filter((entry) => entry.date)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 40);
  }, [friendActivityRows, friendsNameById]);

  const friendLibraryItems = useMemo(() => {
    const rows: Array<MediaItem & { __ownerId: string; __ownerName: string }> = [];

    for (const row of friendActivityRows) {
      if (friendLibraryFriendId !== "all" && row.user_id !== friendLibraryFriendId)
        continue;

      const ownerName = friendsNameById.get(row.user_id) ?? row.user_id;
      const friendItems = Array.isArray(row?.data?.items)
        ? (row.data.items as MediaItem[])
        : [];

      for (const item of friendItems) {
        if (!item || item.isPrivate) continue;
        if (friendLibraryStatus !== "all" && item.status !== friendLibraryStatus)
          continue;

        rows.push({
          ...item,
          __ownerId: row.user_id,
          __ownerName: ownerName,
        });
      }
    }

    return sortMediaItems(rows, friendLibrarySortMode);
  }, [
    friendActivityRows,
    friendLibraryFriendId,
    friendLibraryStatus,
    friendLibrarySortMode,
    friendsNameById,
  ]);

  const selectedFriendProfile = useMemo(() => {
    if (!selectedFriendProfileId) return null;

    const friend = friendsList.find((f) => f.friend_id === selectedFriendProfileId);
    if (!friend) return null;

    const activityRow = friendActivityRows.find(
      (row) => row.user_id === selectedFriendProfileId
    );
    const profileSettings = normalizeSettings(activityRow?.data?.settings);
    const display = getFriendDisplay(friend.friend_id, friend.friend);
    const visibleItems = Array.isArray(activityRow?.data?.items)
      ? (activityRow!.data.items as MediaItem[]).filter((item) => item && !item.isPrivate)
      : [];

    return {
      id: friend.friend_id,
      friend,
      display,
      settings: profileSettings,
      items: visibleItems,
    };
  }, [selectedFriendProfileId, friendsList, friendActivityRows, getFriendDisplay]);

  const friendProfileFilteredItems = useMemo(() => {
    if (!selectedFriendProfile) return [];

    let out = selectedFriendProfile.items.filter(i=>friendFormat==="all"||i.type===friendFormat);

    if (friendProfileView !== "all")
      out = out.filter((item) => item.status === friendProfileView);

    const q = friendProfileQuery.trim().toLowerCase();
    if (q) {
      const privacy = profilePrivacyFromSettings(selectedFriendProfile.settings);
      out = out.filter((item) =>
        [
          item.title,
          privacy.showNotes ? item.notes : "",
          privacy.showTags ? item.tags?.join(" ") : "",
        ].some((value) => String(value || "").toLowerCase().includes(q))
      );
    }

    return sortMediaItems(out, !profilePrivacyFromSettings(selectedFriendProfile.settings).showRatings && friendProfileSortMode.startsWith("rating")?"newest":friendProfileSortMode);
  }, [selectedFriendProfile, friendProfileView, friendProfileQuery, friendProfileSortMode,friendFormat]);

  const friendProfileByStatus = useMemo(() => {
    const map: Record<Status, MediaItem[]> = {
      completed: [],
      in_progress: [],
      planned: [],
      dropped: [],
    };
    for (const item of friendProfileFilteredItems) map[item.status].push(item);
    return map;
  }, [friendProfileFilteredItems]);

  const selectedFriendProfileStats = useMemo(() => {
    return computeVisibleProfileStats(selectedFriendProfile?.items ?? []);
  }, [selectedFriendProfile]);

  const selectedFriendActiveItems = useMemo(() => {
    if (!selectedFriendProfile) return [];

    return sortMediaItems(
      selectedFriendProfile.items.filter((item) => item.status === "in_progress"),
      "updated"
    ).slice(0, 4);
  }, [selectedFriendProfile]);

  const selectedFriendRecentItems = useMemo(() => {
    if (!selectedFriendProfile) return [];

    return sortMediaItems(selectedFriendProfile.items, "updated").slice(0, 4);
  }, [selectedFriendProfile]);

  const ownFriendPreviewItems = useMemo(
    () => items.filter((item) => item && !item.isPrivate),
    [items]
  );
  const ownFriendPreviewStats = useMemo(
    () => computeVisibleProfileStats(ownFriendPreviewItems),
    [ownFriendPreviewItems]
  );

  const selectedFriendComparison = useMemo(() => {
    const friendItems = selectedFriendProfile?.items ?? [];
    const mutualKeys = new Set(friendItems.map(i=>i.type+":"+normTitle(i.title)));
    const mutual = items.filter(i=>!i.isPrivate && normTitle(i.title) && mutualKeys.has(i.type+":"+normTitle(i.title)));
    const friendCompletedTitles = new Set(
      friendItems
        .filter((item) => item.status === "completed")
        .map((item) => normTitle(item.title))
        .filter(Boolean)
    );
    const friendPlannedTitles = new Set(
      friendItems
        .filter((item) => item.status === "planned")
        .map((item) => normTitle(item.title))
        .filter(Boolean)
    );
    const friendInProgressTitles = new Set(
      friendItems
        .filter((item) => item.status === "in_progress")
        .map((item) => normTitle(item.title))
        .filter(Boolean)
    );

    const bothCompleted = items.filter(
      (item) =>
        item.status === "completed" && friendCompletedTitles.has(normTitle(item.title))
    ).length;
    const bothPlanned = items.filter(
      (item) => item.status === "planned" && friendPlannedTitles.has(normTitle(item.title))
    ).length;
    const bothInProgress = items.filter(
      (item) =>
        item.status === "in_progress" &&
        friendInProgressTitles.has(normTitle(item.title))
    ).length;

    const myTags = new Set(
      items
        .flatMap((item) => item.tags ?? [])
        .map(normTag)
        .filter(Boolean)
    );
    const sharedTagCounts = new Map<string, number>();
    for (const item of friendItems) {
      for (const tag of item.tags ?? []) {
        const normalized = normTag(tag);
        if (!normalized || !myTags.has(normalized)) continue;
        sharedTagCounts.set(tag, (sharedTagCounts.get(tag) ?? 0) + 1);
      }
    }

    const sharedTopTags = Array.from(sharedTagCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([tag]) => tag);

    const typeCounts = new Map<MediaType, number>();
    for (const item of friendItems)
      typeCounts.set(item.type, (typeCounts.get(item.type) ?? 0) + 1);
    const friendTopType = Array.from(typeCounts.entries()).sort(
      (a, b) => b[1] - a[1]
    )[0]?.[0];

    return {
      mutual,
      bothCompleted,
      bothPlanned,
      bothInProgress,
      sharedTopTags: sharedTopTags.length ? sharedTopTags.join(" • ") : "—",
      friendTopType: friendTopType ? TYPE_LABEL[friendTopType] : "—",
    };
  }, [items, selectedFriendProfile]);

  /* ================= FILTER ================= */

  const filteredFriendsList = useMemo(() => {
    const q = friendsQuery.trim().toLowerCase();

    return friendsList
      .slice()
      .sort((a, b) => {
        const aName = getFriendDisplay(a.friend_id, a.friend).primary;
        const bName = getFriendDisplay(b.friend_id, b.friend).primary;
        return aName.localeCompare(bName);
      })
      .filter((f) => {
        if (!q) return true;
        const display = getFriendDisplay(f.friend_id, f.friend);
        const searchable = [
          display.primary,
          display.secondary,
          display.baseName,
          display.idTag,
          f.friend?.username,
          f.friend?.display_name,
          f.friend_id,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return searchable.includes(q);
      });
  }, [friendsList, friendsQuery, getFriendDisplay]);

  const filteredIncomingRequests = useMemo(() => {
    const q = friendsQuery.trim().toLowerCase();
    if (!q) return incomingRequests;

    return incomingRequests.filter((r) => {
      const display = getFriendDisplay(r.requester_id, r.requester);
      const searchable = [
        display.primary,
        display.secondary,
        display.baseName,
        display.idTag,
        r.requester?.username,
        r.requester?.display_name,
        r.requester_id,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return searchable.includes(q);
    });
  }, [incomingRequests, friendsQuery, getFriendDisplay]);

  const filteredOutgoingRequests = useMemo(() => {
    const q = friendsQuery.trim().toLowerCase();

    if (!q) return outgoingRequests;

    return outgoingRequests.filter((r) => {
      const display = getFriendDisplay(r.requested_id, r.requested);

      const searchable = [
        display.primary,
        display.secondary,
        display.baseName,
        display.idTag,
        r.requested?.username,
        r.requested?.display_name,
        r.requested_id,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return searchable.includes(q);
    });
  }, [outgoingRequests, friendsQuery, getFriendDisplay]);

  const tagFilterOptions = useMemo(() => {
    const tagSet = new Set<string>();
    for (const item of items) {
      for (const tag of item.tags ?? []) {
        const clean = cleanSubject(String(tag || ""));
        if (clean) tagSet.add(clean);
      }
    }

    return [
      { value: "all", label: "All tags" },
      ...Array.from(tagSet)
        .sort((a, b) => a.localeCompare(b))
        .map((tag) => ({ value: tag, label: tag })),
    ];
  }, [items]);

  const filtered = useMemo(() => {
    if (!["all","completed","in_progress","planned","dropped"].includes(view)) return [];
    let out = items.filter(i=>(!yearFilter||timelineDateForItem(i).slice(0,4)===yearFilter)&&(!minScore||typeof i.rating==="number"&&i.rating>=Number(minScore))&&(!maxScore||typeof i.rating==="number"&&i.rating<=Number(maxScore)));

    if (kindFilter.length) out = out.filter(i=>kindFilter.includes(i.type));
    if (view === "completed") out = out.filter((i) => i.status === "completed");
    if (view === "in_progress") out = out.filter((i) => i.status === "in_progress");
    if (view === "planned") out = out.filter((i) => i.status === "planned");
    if (view === "dropped") out = out.filter((i) => i.status === "dropped");

    if (favoriteOnly) out = out.filter((i) => !!i.favorite);

    if (tagFilter !== "all") {
      const selectedTag = tagFilter.toLowerCase();
      out = out.filter((i) =>
        (i.tags ?? []).some(
          (tag) => cleanSubject(String(tag || "")).toLowerCase() === selectedTag
        )
      );
    }

    if (query) {
      const q = query.toLowerCase();
      out = out.filter((i) =>
        [i.title, i.notes, i.tags.join(" ")].some((v) =>
          String(v || "").toLowerCase().includes(q)
        )
      );
    }

    return sortMediaItems(out.map(i => displayProgress(i, catalogTotals)), sortMode);
  }, [catalogTotals, items, kindFilter, view, query, sortMode, favoriteOnly, tagFilter,minScore,maxScore,yearFilter]);

  const grouped = useMemo(() => {
    if (groupMode === "none") return null;

    const map = new Map<string, MediaItem[]>();
    for (const i of filtered) {
      const baseDate = timelineDateForItem(i).slice(0, 10);
      const k = toGroupKey(groupMode, baseDate);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(i);
    }
    return Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [filtered, groupMode]);

  const byStatusFiltered = useMemo(() => {
    const map: Record<Status, MediaItem[]> = {
      completed: [],
      in_progress: [],
      planned: [],
      dropped: [],
    };
    for (const i of filtered) map[i.status].push(i);
    return map;
  }, [filtered]);

  /* ================= STATS ================= */

  const statsSource = useMemo(() => view === "stats" ? items.map(i => displayProgress(i, catalogTotals)) : [], [view,items,catalogTotals]);
  const statsPeriods = useMemo(() => {
    const months = [...new Set(statsSource.map(i => statsDate(i).slice(0,7))
      .filter(m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m)))].sort().reverse();
    return {months, years: [...new Set(months.map(m => m.slice(0,4)))]};
  }, [statsSource]);
  const period = statsPeriods.months.includes(statsMonth) || statsPeriods.years.includes(statsMonth)
    ? statsMonth : "all";
  const selectedYear = period.slice(0,4);
  const statsItems = useMemo(() => statsSource.filter(i => !excludeTypes.has(i.type) &&
    (period === "all" || statsDate(i).startsWith(period))), [statsSource, period, excludeTypes]);

  const statusCounts = useMemo(() => {
    const base: Record<Status, number> = {
      completed: 0,
      in_progress: 0,
      planned: 0,
      dropped: 0,
    };
    for (const i of statsItems) base[i.status] += 1;
    return base;
  }, [statsItems]);

  const typeCounts = useMemo(() => {
    const map = new Map<MediaType, number>();
    for (const i of statsItems) map.set(i.type, (map.get(i.type) ?? 0) + 1);
    return Array.from(map.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count);
  }, [statsItems]);

  const avgByType = useMemo(() => {
    const map = new Map<MediaType, { sum: number; count: number }>();
    for (const i of statsItems) {
      if (i.status !== "completed" || typeof i.rating !== "number" || !Number.isFinite(i.rating) || i.rating < 0 || i.rating > 10) continue;
      const cur = map.get(i.type) ?? { sum: 0, count: 0 };
      cur.sum += i.rating;
      cur.count += 1;
      map.set(i.type, cur);
    }
    return Array.from(map.entries())
      .map(([type, v]) => ({
        type,
        avg: v.count ? v.sum / v.count : 0,
        count: v.count,
      }))
      .sort((a, b) => b.avg - a.avg);
  }, [statsItems]);

  const totalCompleted=statusCounts.completed;
  const ratedCount=avgByType.reduce((n,r)=>n+r.count,0);
  const meanRating=ratedCount ? avgByType.reduce((n,r)=>n+r.avg*r.count,0)/ratedCount : null;
  const timing=useRuntimeStats(statsSource);
  const completedPoints=useMemo(()=>statsSource.filter(i=>i.status==="completed"&&!excludeTypes.has(i.type)).map(i=>{
    const info=timing.report.get(i.id);
    return {title:i.title,date:statsDate(i),type:TYPE_LABEL[i.type],rating:i.rating,tags:displayTags(i.tags||[]),minutes:info?.minutes||0,missing:info?.missing,estimated:info?.estimated,favorite:i.favorite};
  }),[statsSource,excludeTypes,timing.report]);
  const periodPoints=useMemo(()=>period==="all"?completedPoints:completedPoints.filter(i=>i.date.startsWith(period)),[completedPoints,period]);
  const totalRuntimeMinutesCompleted = periodPoints.reduce((sum,i)=>sum+i.minutes,0);
  const rewatchTotals=useMemo(()=>{
    const repeated=new Set<string>();
    let rewatches=0;
    for(const i of statsItems){
      if(i.status!=="completed")continue;
      const n=Math.max(0,Math.floor(i.rewatchCount||0));
      if(n){rewatches+=n;repeated.add(timeKey(i))}
    }
    return {rewatches,itemsRewatched:repeated.size};
  },[statsItems]);

  const topTags = useMemo(() => {
    const map = new Map<string, number>();
    for (const i of statsItems) {
      if (i.status !== "completed") continue;
      if (excludeTypes.has(i.type)) continue;

      for (const t of displayTags(i.tags ?? [])) {
        const k = String(t || "").trim();
        if (!k) continue;
        map.set(k, (map.get(k) ?? 0) + 1);
      }
    }
    return Array.from(map.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);
  }, [statsItems, excludeTypes]);

  const genreCounts = useMemo(()=>topTags.slice(0,8).map(({tag,count})=>({label:tag,value:count})),[topTags]);

  const monthlyCompleted = useMemo(() => {
    const now = new Date();
    const months: Array<{ key: string; label: string; count: number }> = [];

    for (let back = 11; back >= 0; back--) {
      const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const key = `${y}-${m}`;
      const label = d.toLocaleString(undefined, { month: "short" });
      months.push({ key, label, count: 0 });
    }

    const idx = new Map(months.map((x, i) => [x.key, i]));

    for (const i of statsSource) {
      if (i.status !== "completed") continue;
      if (excludeTypes.has(i.type)) continue;

      const dateStr = statsDate(i).slice(0, 7);
      if (!dateStr) continue;

      const pos = idx.get(dateStr);
      if (pos !== undefined) months[pos].count += 1;
    }

    const max = Math.max(1, ...months.map((x) => x.count));
    return { months, max };
  }, [statsSource, excludeTypes]);

  const bestMonth = useMemo(() => {
    const best = monthlyCompleted.months.reduce(
      (acc, m) => (m.count > acc.count ? m : acc),
      { key: "—", label: "—", count: 0 }
    );
    return best;
  }, [monthlyCompleted]);

  const completionStreak = useMemo(() => {
    const daysSet = new Set<string>();

    for (const i of statsSource) {
      if (i.status !== "completed") continue;
      if (excludeTypes.has(i.type)) continue;

      const day = completionDay(i);
      if (day) daysSet.add(day);
    }

    const days = Array.from(daysSet).sort();
    if (!days.length) return { longest: 0, current: 0 };

    const toDate = (s: string) => new Date(s + "T00:00:00");
    const diffDays = (a: Date, b: Date) =>
      Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));

    let longest = 1;
    let run = 1;

    for (let i = 1; i < days.length; i++) {
      const prev = toDate(days[i - 1]);
      const cur = toDate(days[i]);
      if (diffDays(prev, cur) === 1) {
        run += 1;
        longest = Math.max(longest, run);
      } else {
        run = 1;
      }
    }

    const today = todayYMD();
    let current = 0;
    const cursor = new Date(today + "T00:00:00Z");
    while (true) {
      const key = cursor.toISOString().slice(0, 10);
      if (!daysSet.has(key)) break;
      current += 1;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }

    return { longest, current };
  }, [statsSource, excludeTypes]);

  const gameHoursStats = useMemo(() => {
    const games = statsSource.filter((i) => i.type === "game" && i.status!=="planned" && !excludeTypes.has(i.type))
      .map(i=>i.loggedMinutes!=null?{...i,hoursPlayed:i.loggedMinutes/60}:i);
    const withHours = games.filter(
      (g) => typeof g.hoursPlayed === "number" && Number.isFinite(g.hoursPlayed) && g.hoursPlayed >= 0
    );

    const totalHours = withHours.reduce((a, b) => a + (b.hoursPlayed ?? 0), 0);
    const avgHours = withHours.length ? totalHours / withHours.length : 0;

    const top = withHours
      .slice()
      .sort((a, b) => (b.hoursPlayed ?? 0) - (a.hoursPlayed ?? 0))[0];

    return {
      totalHours,
      avgHours,
      topGameTitle: top?.title ?? "—",
      topGameHours: top?.hoursPlayed ?? 0,
    };
  }, [statsSource, excludeTypes]);

  const mostRewatchedItem = useMemo(()=>{
    const totals=new Map<string,{title:string;count:number}>();
    let best={title:"—",count:0};
    for(const i of statsSource){
      if(i.status!=="completed"||excludeTypes.has(i.type)||!i.rewatchCount)continue;
      const key=timeKey(i), entry=totals.get(key)??{title:i.title,count:0};
      entry.count+=Math.max(0,Math.floor(i.rewatchCount));
      totals.set(key,entry);
      if(entry.count>best.count)best=entry;
    }
    return best;
  },[statsSource,excludeTypes]);

  const yearGenreCompare = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const thisYearStart = `${y}-01`;
    const lastYearStart = `${y - 1}-01`;
    const lastYearEnd = `${y - 1}-12-31`;

    const countTags = (start: string, end?: string) => {
      const map = new Map<string, number>();
      for (const i of statsSource) {
        if (i.status !== "completed") continue;
        if (excludeTypes.has(i.type)) continue;

        const d = statsDate(i).slice(0,7);
        if (!d) continue;
        if (d < start) continue;
        if (end && d > end) continue;

        for (const t of displayTags(i.tags ?? [])) {
          const k = String(t || "").trim();
          if (!k) continue;
          map.set(k, (map.get(k) ?? 0) + 1);
        }
      }
      const top = Array.from(map.entries()).sort((a, b) => b[1] - a[1])[0];
      return top ? { tag: top[0], count: top[1] } : { tag: "—", count: 0 };
    };

    const thisYearTop = countTags(thisYearStart, String(y)+"-12");
    const lastYearTop = countTags(lastYearStart, lastYearEnd);

    return { thisYearTop, lastYearTop, year: y };
  }, [statsSource, excludeTypes]);

  const activeFilters=kindFilter.length+Number(!!minScore)+Number(!!maxScore)+Number(!!yearFilter)+Number(favoriteOnly)+Number(tagFilter!=="all");
  const clearStackFilters = useCallback(() => { setMinScore("");setMaxScore("");setYearFilter("");
    setKindFilter([]);
    setQuery("");
    setTagFilter("all");
    setFavoriteOnly(false);
    setMobileFiltersOpen(false);
  }, []);

  const handleLogout = useCallback(async () => {
    if (!userId) return;

    try {
      setSaveStatus("Logging out…");

      if (items.length > 0) saveLocalBackup(items, userId);

      const { error } = await supabase.auth.signOut();
      if (error) throw error;

      saveLocalActiveUserId(null);
      saveSessionConfirmedUserId(null);
      loadGenerationRef.current += 1;
      activeAuthUserRef.current = null;
      confirmedUserIdRef.current = null;
      lastPersistedFingerprintRef.current = "";
      loadedUserIdRef.current = null;
      setLoadedUserId(null);
      setPendingAuthUser(null);
      setAuthEmail("");
      setUserId(null);
      setEditUndo(null);pendingEdit.current=null;
      setItems([]);
      setFeedbackEntries([]);
      setPendingStackBackup(null);
      setFriendsList([]);
      setIncomingRequests([]);
      setOutgoingRequests([]);
      setFriendActivityRows([]);
      setSelectedFriendProfileId(null);
      setSelectedFriendIds([]);
      setCloudLoaded(false);
      setCloudExtraData({});
      setSaveStatus("Logged out");

      if (typeof window !== "undefined") {
        window.location.href = "/";
      }
    } catch (e) {
      console.error(e);
      setSaveStatus("Logout failed");
    }
  }, [items, userId, saveLocalBackup]);

  /* ================= UI ================= */

  const displayCombinedTags = useMemo(() => {
    return uniqTags([...(autoTags ?? []), ...(manualTags ?? [])]);
  }, [autoTags, manualTags]);

  const isWideBoard = view === "all" && boardView;

  const libraryStyle = initialPoster || settings.libraryStyle==="poster" ? "poster" : "detailed";
  const posterSize = settings.posterSize ?? DEFAULT_SETTINGS.posterSize;
  const surfaceStyle: StackSurfaceStyle = "glass";
  const cornerStyle = settings.cornerStyle ?? DEFAULT_SETTINGS.cornerStyle;
  const backgroundImageUrl = String(settings.backgroundImageUrl ?? "").trim();
  const bannerImageUrl = String(settings.bannerImageUrl ?? "").trim();
  const listDisplayPrefs: ListDisplayPreferences = {
    showRating: settings.showListRating !== false,
    showType: settings.showListType !== false,
    showProgress: settings.showListProgress !== false,
    showNotes: settings.showListNotes !== false,
    showTags: settings.showListTags !== false,
  };

  const accountDataReady =
    !userId || (cloudLoaded && loadedUserId === userId);
  const showingVerifiedSessionCache =
    !!userId && hasSessionDisplayCache && !accountDataReady;

  const [warmUser,warm]=useState<string|null>(null);
  const [reduced,reduce]=useState(false),[haptic,vibrate]=useState(false);
  function devicePref(key:string,value:boolean){
    (key==="motion"?reduce:vibrate)(value);
    try{localStorage.setItem("stack-ui-"+key,String(value))}catch{}
  }
  useEffect(()=>{
    try{reduce(localStorage.getItem("stack-ui-motion")==="true");vibrate(localStorage.getItem("stack-ui-haptic")==="true")}catch{}
  },[]);
  useEffect(()=>{
    if(!userId||!cloudLoaded||loadedUserId!==userId){warm(null);return}
    if(view==="discover"){warm(userId);return}
    if(warmUser===userId||(navigator as Navigator & {connection?:{saveData?:boolean}}).connection?.saveData)return;
    const timer=setTimeout(()=>{if(!document.hidden){warm(userId);void import("./CatalogShelf").catch(()=>{})}},1200);
    return ()=>clearTimeout(timer);
  },[view,userId,loadedUserId,cloudLoaded,warmUser]);
  const profilePicks=useMemo(()=>view==="friends"?items.filter(i=>i.favorite&&!i.isPrivate&&!!(i.posterOverrideUrl||i.posterUrl)).slice(0,6):[],[view,items]);
  const positions=useRef(new Map<string,number>());
  const [updateReady,setUpdateReady]=useState(false);
  const touchedDraft=useRef(false);
  useEffect(()=>{
    const touch=(e:Event)=>{
      const target=e.target;
      if(target instanceof HTMLElement && !target.closest(".library-tools, .catalog-page, [aria-label='Filters']")) touchedDraft.current=true;
    };
    document.addEventListener("input",touch,true);
    document.addEventListener("change",touch,true);
    return ()=>{document.removeEventListener("input",touch,true);document.removeEventListener("change",touch,true)};
  },[]);
  useEffect(()=>{
    const check=(event:Event)=>{
      if(!(event instanceof CustomEvent) || !event.detail)return;
      if(document.hidden||!navigator.onLine||!userId||loadedUserId!==userId||!cloudLoaded||confirmedUserIdRef.current!==userId)return;
      if(!["all","completed","planned","in_progress","dropped","stats"].includes(view) ||
        touchedDraft.current || form.title?.trim() || feedbackText.trim() || document.querySelector("dialog[open],input:focus,textarea:focus,select:focus") ||
        pendingStackBackup || undoState || editUndo || pendingEdit.current || adding || applying ||
        savePendingCountRef.current || cloudDirtyRef.current ||
        persistenceFingerprint(items,settings,feedbackEntries)!==lastPersistedFingerprintRef.current){
        setUpdateReady(true);return;
      }
      const url=new URL(location.href);
      url.searchParams.set("_stack_refresh",String(Date.now()));
      try{sessionStorage.setItem("stack-last-update",(event as CustomEvent<string>).detail)}catch{return}
      location.replace(url.toString());
    };
    window.addEventListener("stack-update",check);
    return ()=>window.removeEventListener("stack-update",check);
  });
  function navigateTab(event: React.MouseEvent<HTMLDivElement>) {
    if (!userId || !cloudLoaded || loadedUserId !== userId ||
        confirmedUserIdRef.current !== userId || event.defaultPrevented ||
        event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if(haptic && event.target instanceof Element && event.target.closest("button:not(:disabled),.ui-dock a"))navigator.vibrate?.(8);
    const link = event.target instanceof Element
      ? event.target.closest<HTMLAnchorElement>(".ui-nav a, .ui-status a, .ui-dock a, a.ui-brand, .pref-menu a") : null;
    if (!link || link.origin !== location.origin || !routes[link.pathname] ||
        link.search || link.hash || link.target || link.hasAttribute("download")) return;
    positions.current.set(location.pathname,window.scrollY);
    if(link.pathname==="/settings")setSettingsTab("menu");
    if(link.pathname==="/friends"&&view!=="friends")setSelectedFriendProfileId(null);
    if (link.pathname !== location.pathname) window.history.pushState(null, "", link.pathname);
    event.preventDefault();
    requestAnimationFrame(()=>{if(location.pathname===link.pathname)window.scrollTo(0,positions.current.get(link.pathname)??0)});
  }

  const retrySync = userId && syncFailed && !accountDataReady ? (
    <button type="button" className="rounded-lg px-3 py-2 bg-white/10"
      onClick={() => { if (confirmedUserIdRef.current === userId && activeAuthUserRef.current === userId) void loadCloud(userId); }}>Retry sync</button>
  ) : null;

  if (pendingAuthUser) {
    const accountLabel = pendingAuthUser.email || `${pendingAuthUser.id.slice(0, 8)}…`;
    return (
      <div className="min-h-screen bg-[#03060e] text-neutral-100 grid place-items-center px-4">
        <div className="w-full max-w-lg rounded-3xl border border-white/10 bg-neutral-950/90 p-6 sm:p-8 shadow-2xl">
          <div className="text-[11px] uppercase tracking-[0.2em] text-neutral-500">Account safety check</div>
          <h1 className="text-2xl font-semibold mt-2">Confirm your Stack account</h1>
          <p className="text-sm text-neutral-400 mt-3 leading-6">
            {pendingAuthUser.reason === "account-changed"
              ? "Stack detected a different Supabase account than the one previously verified on this browser. No library data has been loaded."
              : "Stack is enabling strict account isolation on this browser. Confirm the Supabase account below before any library data is loaded."}
          </p>
          <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <div className="text-xs text-neutral-500">Verified Supabase session</div>
            <div className="text-sm font-medium mt-1 break-all">{accountLabel}</div>
            <div className="text-[11px] text-neutral-600 mt-1 break-all">{pendingAuthUser.id}</div>
          </div>
          <div className="mt-5 flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={() => beginVerifiedAccountLoad(pendingAuthUser.id)}
              className="flex-1 px-4 py-3 rounded-xl bg-white text-black text-sm font-medium hover:bg-neutral-200"
            >
              Yes, continue as {accountLabel}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="px-4 py-3 rounded-xl border border-white/15 bg-white/5 text-sm text-neutral-300 hover:bg-white/10"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (userId && !accountDataReady && !hasSessionDisplayCache) {
    return (
      <div
        className="min-h-screen text-neutral-100 relative overflow-hidden"
        style={{
          background: backgroundImageUrl
            ? `linear-gradient(rgba(3,6,14,0.64), rgba(3,6,14,0.78)), url(${JSON.stringify(backgroundImageUrl)}) center / cover fixed`
            : "#03060e",
        }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 sm:py-7">
          <div className="rounded-3xl border border-white/10 bg-black/35 backdrop-blur-xl overflow-hidden">
            <div
              className="h-36 sm:h-44 bg-[#050914] bg-cover bg-center relative"
              style={{
                backgroundImage: bannerImageUrl
                  ? `url(${JSON.stringify(bannerImageUrl)})`
                  : "var(--stack-custom-banner-image, none)",
              }}
            >
              <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/35 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
                <div className="text-[11px] uppercase tracking-[0.2em] text-neutral-500">Stack</div>
                <div className="text-2xl sm:text-3xl font-semibold mt-1">Your media library</div>
                <div className="text-sm text-neutral-400 mt-1">Securely syncing your verified account…</div>
              </div>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((n) => (
              <div key={n} className="h-20 rounded-2xl border border-white/10 bg-white/[0.035] animate-pulse" />
            ))}
          </div>

          <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="space-y-2">
                <div className="aspect-[2/3] rounded-2xl border border-white/10 bg-white/[0.035] animate-pulse" />
                <div className="h-3 rounded-full bg-white/[0.05] animate-pulse" />
              </div>
            ))}
          </div>

          <div className="mt-6 flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/35 backdrop-blur-xl px-4 py-3">
            <div className="min-w-0">
              <div className="text-xs text-neutral-500">{saveStatus || "Verifying account data…"}</div>
              {authEmail ? <div className="text-[11px] text-neutral-600 mt-0.5 truncate">{authEmail}</div> : null}
            </div>
            {retrySync}
            <button
              type="button"
              onClick={handleLogout}
              className="shrink-0 px-3 py-2 rounded-xl border border-white/15 bg-white/5 text-xs text-neutral-300 hover:bg-white/10"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div data-still={reduced} onClickCapture={navigateTab}
        className={[
          "min-h-screen stack-bg relative overflow-x-hidden",
          settings.compactMode ? "stack-compact" : "",
          `stack-library-${libraryStyle}`,
          `stack-poster-${posterSize}`,
          `stack-surface-${surfaceStyle}`,
          `stack-corners-${cornerStyle}`,
          showingVerifiedSessionCache ? "pointer-events-none" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <style>{`.overview-cards>*{min-width:0;overflow-wrap:anywhere}
@media(max-width:639px){.overview-cards>*{padding:12px!important}.overview-cards .text-2xl{font-size:20px}}
.stack-bg{--control-radius:12px;--panel-radius:18px}
.stack-corners-square{--control-radius:0px;--panel-radius:0px}
.stack-bg :is(button,input:not([type=radio],[type=checkbox],[type=range]),textarea,select,summary,.ui-nav a,.ui-status a):not(.rounded-full){border-radius:var(--control-radius)}
.stack-bg :is(.stack-surface,.stack-dialog-panel,.stack-poster-card,.catalog-page article,.overview-cards>div){border-radius:var(--panel-radius)}
.stack-bg .stack-dialog[open] .stack-dialog-panel{background:#0c1519!important;color:#f5f9fa;overflow:hidden;max-height:100%}
.stack-bg dialog.stack-dialog::backdrop{background:rgba(2,6,12,.8)!important}
.stack-bg .stack-dialog .stack-formats{display:flex;flex-wrap:wrap;gap:6px}
.stack-formats button{padding:0 10px;font-size:14px}
.stack-bg .stack-dialog :is(input,select){background-color:#141f25;color:white;border:1px solid #465660}
.stack-bg .stack-dialog .text-neutral-500{color:#b4c2ca}
.stack-bg .ui-friends .stack-surface,.stack-bg .ui-friends .p-5,.stack-bg .ui-friends .p-6{padding:14px}
.ui-stack .ui-friends :is(.space-y-5,.space-y-6)>*+*{margin-top:12px}
.ui-stack .ui-friends .text-3xl{font-size:22px;line-height:1.25}
.ui-stack .ui-friends :is(.gap-5,.gap-6){gap:12px}
.ui-stack .ui-friends .stack-surface,.ui-stack .catalog-page .stack-surface{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}
.ui-stack :is(.catalog-page article,.series-card,.ui-event,.stack-poster-card){content-visibility:auto;contain-intrinsic-size:auto 350px}
.ui-stack .ui-event{contain-intrinsic-size:auto 82px}
.ui-stack .pref-menu :is(button,a){min-height:48px;padding:12px 6px}
.ui-stack .pref-menu{max-width:900px}
@media(min-width:800px){.pref-menu{display:grid;grid-template-columns:1fr 1fr;column-gap:24px}}
@media(max-width:639px){
 .stack-bg .stack-surface,.stack-bg .ui-dock{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}
 .stack-bg .ui-dock{background:var(--depth)}
 .stack-bg .stack-dialog .stack-formats button{flex:1 1 28%;font-size:13px;padding:0 4px}
 .stack-bg .stack-dialog .stack-formats button:first-child{flex-basis:100%}
 html[data-typing="1"] .stack-bg .ui-dock{visibility:hidden;pointer-events:none}
 html[data-typing="1"] :is(input,textarea){scroll-margin-block:76px}
 .ui-stack .ui-friends .p-4{padding:10px}
}
@media(prefers-reduced-motion:no-preference){[data-still=false] .insights{animation:stack-in .16s ease-out}}
@media(min-width:640px){.ui-stack .profile-links{display:none}}
.ui-stack [hidden]{display:none!important}
.ui-stack .library-tools{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px}
.ui-stack .library-tools>*{min-width:0;width:auto;min-height:44px;background:var(--depth);border:1px solid var(--edge);padding:0 12px;border-radius:var(--curve);color:var(--ink)}
.ui-stack .library-tools button{color:var(--tint)}
.ui-stack .pref-menu{max-width:760px;margin-inline:auto;border-radius:20px;padding:4px 18px}
.pref-menu :is(button,a){display:flex;justify-content:space-between;align-items:center;padding:16px 2px;width:100%;text-align:left;border-bottom:1px solid var(--edge)}
.pref-menu small{display:block;color:var(--quiet);margin-top:4px;font-size:13px}
.pref-menu :is(button,a):hover{color:var(--tint)}
.ui-stack .ui-options button{min-height:44px;border-radius:18px}
.ui-stack .ui-options button[aria-pressed=true]{border-color:var(--tint);background:var(--wash);color:var(--ink);box-shadow:inset 0 0 0 1px var(--tint)}
@media(max-width:639px){.ui-stack .ui-nav{display:none}.library-tools input{grid-column:1/-1}.ui-stack .library-tools{grid-template-columns:1fr 1fr}.ui-status svg{display:none}.ui-stack .ui-options button{padding-inline:7px}.ui-stack .ui-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}}
@keyframes stack-in{from{opacity:.65;scale:.975}to{opacity:1;scale:1}}
@keyframes stack-count{from{color:var(--tint);scale:1.08}to{scale:1}}
@keyframes stack-placeholder{50%{opacity:.5}}
@media(prefers-reduced-motion:no-preference){
[data-still=false] .stack-dialog[open] .stack-dialog-panel,[data-still=false] .ui-charts,[data-still=false] .ui-fold[open]>:not(summary){animation:stack-in .16s ease-out;transform-origin:var(--origin,center)}
[data-still=false] .progress-pulse,[data-still=false] .stack-pick{display:inline-block;animation:stack-count .16s ease-out}
[data-still=false] .ui-stack button:active{scale:.98}
[data-still=false] .catalog-wait{animation:stack-placeholder 1.3s ease-in-out infinite}
}
[data-still=true] *,[data-still=true] *::before,[data-still=true] *::after{animation:none!important;transition:none!important}
.stack-formats button{min-height:44px!important;border:1px solid #64748b!important;color:#e5e7eb!important;background:#111827!important}
        .stack-formats button[aria-pressed=true]{background:#6ee7b7!important;color:#052e24!important;border-color:#a7f3d0!important;font-weight:700}
        .stack-formats button[aria-pressed=true]::before{content:"✓ ";font-weight:900}
        button:not(:disabled){cursor:pointer;transition:background-color .15s,opacity .15s}button:not(:disabled):active{opacity:.62}button:disabled{opacity:.6}`}</style>
        {updateReady&&<div role="status" className="fixed inset-x-4 bottom-24 z-50 mx-auto w-fit bg-neutral-950 rounded-xl px-4 py-3">Update ready · Finish edits and reopen Stack. <button className="p-2" onClick={()=>setUpdateReady(false)}>Dismiss</button></div>}
        {notice&&<div className="fixed z-[9999] top-[calc(env(safe-area-inset-top)+16px)] left-1/2 -translate-x-1/2 rounded-xl border border-white/30 font-semibold shadow-xl px-4 py-3 w-max max-w-[90vw] pointer-events-none" style={{background:/failed|retry|choose a date|not saved|could not/i.test(notice)?"#991b1b":"#047857",color:"white"}} role="status">{notice}</div>}
        {report&&!showingVerifiedSessionCache&&<button className="fixed z-[100] top-[calc(env(safe-area-inset-top)+16px)] inset-x-6 mx-auto rounded-xl bg-emerald-900 text-white p-3" onClick={openReport}>Resolved · {report.message.slice(0,60)} · View feedback</button>}
        {showingVerifiedSessionCache ? (
          <div
            className="fixed top-3 right-3 sm:top-4 sm:right-4 z-[70] pointer-events-none"
            aria-live="polite"
            aria-label="Stack is securely revalidating your account data"
          >
            <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-white/10 bg-black/85 px-3 py-2 shadow-xl backdrop-blur-xl">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-neutral-200">Secure sync</div>
                <div className="max-w-[240px] truncate text-[10px] text-neutral-500">
                  {saveStatus || "Revalidating your account…"}
                </div>
              </div>
              {retrySync}
              <button
                type="button"
                onClick={handleLogout}
                className="px-2.5 py-1.5 rounded-lg border border-white/10 bg-white/5 text-[10px] text-neutral-300 hover:bg-white/10 cursor-pointer"
              >
                Sign out
              </button>
            </div>
          </div>
        ) : null}

        <style>{`
          :root {
            --stack-theme-bg: ${STACK_COLOR_THEMES.midnight.bg};
            --stack-theme-fg: ${STACK_COLOR_THEMES.midnight.fg};
            --stack-theme-surface: ${STACK_COLOR_THEMES.midnight.surface};
            --stack-theme-accent: ${STACK_COLOR_THEMES.midnight.accent};
            --stack-theme-good: ${STACK_COLOR_THEMES.midnight.good};
            --stack-theme-good-border: ${STACK_COLOR_THEMES.midnight.goodBorder};
            --stack-theme-bad: ${STACK_COLOR_THEMES.midnight.bad};
            --stack-theme-bad-border: ${STACK_COLOR_THEMES.midnight.badBorder};
            --stack-theme-focus: ${STACK_COLOR_THEMES.midnight.focus};
            --stack-theme-ring: ${STACK_COLOR_THEMES.midnight.ring};
          }

          .stack-bg {
            background: var(--stack-custom-background, var(--stack-theme-bg)) !important;
            color: var(--stack-theme-fg) !important;
          }

          .stack-surface-glass .stack-surface {
            backdrop-filter: blur(22px) saturate(1.16);
            -webkit-backdrop-filter: blur(22px) saturate(1.16);
          }

          /* Square means square. Keep only intentional circular controls round. */
          .stack-corners-square :where(
            [class~="rounded-[2rem]"],
            .rounded-3xl,
            .rounded-2xl,
            .rounded-xl,
            .rounded-lg,
            .rounded-md
          ) {
            border-radius: 0 !important;
          }

          .stack-corners-square .rounded-full {
            border-radius: 9999px !important;
          }

          /* Pre-paint preference is applied before React/route hydration. */
          html[data-stack-corner-style="square"] .stack-bg :where(
            [class~="rounded-[2rem]"], .rounded-3xl, .rounded-2xl,
            .rounded-xl, .rounded-lg, .rounded-md
          ) { border-radius: 0 !important; }
          html[data-stack-corner-style="square"] .stack-bg .rounded-full {
            border-radius: 9999px !important;
          }

          .stack-poster-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
            gap: 1rem;
          }

          .stack-poster-small .stack-poster-grid {
            grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
            gap: 0.75rem;
          }

          .stack-poster-large .stack-poster-grid {
            grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
            gap: 1.15rem;
          }

          .stack-poster-card {
            position: relative;
            overflow: hidden;
            border: 1px solid rgba(255,255,255,0.09);
            background: rgba(7,10,18,0.76);
            box-shadow: 0 12px 34px rgba(0,0,0,0.22);
            transition: transform 160ms ease, border-color 160ms ease, box-shadow 160ms ease;
          }

          @media (min-width: 640px) {
            .stack-poster-grid { align-items: stretch; }
            .stack-poster-card { height: 100%; display: flex; flex-direction: column; }
            .stack-poster-card > .p-3 { flex: 1; display: flex; flex-direction: column; }
            .stack-poster-card > .p-3 > select { margin-top: auto; }
            .stack-poster-card > .p-3 > .grid:last-child { flex: none; }
            .stack-poster-card > .p-3 > div:has(+ select) { min-height: 1.25rem; }
          }

          .stack-poster-card:hover {
            transform: translateY(-2px);
            border-color: rgba(255,255,255,0.18);
            box-shadow: 0 18px 46px rgba(0,0,0,0.28);
          }

          .stack-classic-row {
            border-radius: 0.75rem !important;
            background: rgba(5,7,13,0.82) !important;
          }

          .stack-library-classic .stack-mobile-item-card {
            border-radius: 0.75rem !important;
            box-shadow: none !important;
          }

          .stack-section-kicker {
            letter-spacing: .18em;
            text-transform: uppercase;
            font-size: 10px;
            color: rgba(163,163,163,.76);
          }

          .stack-settings-tabs {
            display: grid;
            grid-template-columns: repeat(5, minmax(0, 1fr));
            gap: .5rem;
          }

          .stack-admin-grid {
            display: grid;
            grid-template-columns: minmax(260px, 0.78fr) minmax(0, 1.72fr);
            gap: 1rem;
            align-items: start;
          }

          @media (max-width: 900px) {
            .stack-admin-grid { grid-template-columns: 1fr; }
          }

          @media (max-width: 639px) {
            .stack-settings-tabs {
              display: flex;
              overflow-x: auto;
              scrollbar-width: none;
              overscroll-behavior-inline: contain;
              scroll-snap-type: x proximity;
            }
            .stack-settings-tabs::-webkit-scrollbar { display: none; }
            .stack-settings-tabs > button {
              min-width: 7.25rem;
              flex: 0 0 auto;
              scroll-snap-align: start;
            }
          }

          @media (max-width: 639px) {
            .stack-poster-grid,
            .stack-poster-small .stack-poster-grid,
            .stack-poster-large .stack-poster-grid {
              grid-template-columns: repeat(2, minmax(0, 1fr));
              gap: .75rem;
            }
          }

          .stack-surface {
            background: color-mix(in srgb, var(--stack-theme-surface) 92%, rgba(3, 6, 14, 0.08)) !important;
            box-shadow: 0 16px 46px rgba(0, 0, 0, 0.22), 0 0 0 1px var(--stack-theme-ring) inset;
          }

          .stack-surface,
          .stack-poster-card,
          .stack-mobile-item-card {
            transition: border-color 160ms ease, background-color 160ms ease, box-shadow 160ms ease, transform 160ms ease;
          }

          .stack-shell-divider {
            border-color: rgba(255, 255, 255, 0.08);
          }

          .stack-accent {
            background: var(--stack-theme-accent) !important;
          }

          .stack-good {
            background: var(--stack-theme-good) !important;
            border-color: var(--stack-theme-good-border) !important;
          }

          .stack-bad {
            background: var(--stack-theme-bad) !important;
            border-color: var(--stack-theme-bad-border) !important;
          }

          .stack-bg input:focus,
          .stack-bg textarea:focus,
          .stack-bg select:focus {
            border-color: var(--stack-theme-focus) !important;
            box-shadow: 0 0 0 1px color-mix(in srgb, var(--stack-theme-focus) 42%, transparent);
          }

          .stack-compact .p-5 { padding: 0.85rem !important; }
          .stack-compact .p-4 { padding: 0.75rem !important; }
          .stack-compact .p-3 { padding: 0.6rem !important; }
          .stack-compact .space-y-6 > :not([hidden]) ~ :not([hidden]) { margin-top: 1rem !important; }
          .stack-compact .space-y-4 > :not([hidden]) ~ :not([hidden]) { margin-top: 0.75rem !important; }
          .stack-compact .space-y-3 > :not([hidden]) ~ :not([hidden]) { margin-top: 0.5rem !important; }
          .stack-compact:not(.stack-corners-square) .rounded-3xl { border-radius: 1.15rem !important; }
          .stack-compact:not(.stack-corners-square) .rounded-2xl { border-radius: 0.9rem !important; }

          @media (max-width: 639px) {
            .stack-bg { min-height: 100dvh; }

            .stack-mobile-item-card {
              background: rgba(8, 12, 22, 0.86) !important;
              border-color: rgba(255,255,255,0.14) !important;
              box-shadow: 0 18px 54px rgba(0,0,0,0.28);
            }

            .stack-mobile-item-card select,
            .stack-mobile-item-card button,
            .stack-mobile-item-card input {
              min-height: 40px;
            }

            .stack-mobile-item-card [title="Open details"] {
              width: 5rem !important;
              height: 6.5rem !important;
            }

            .stack-mobile-readable-surface {
              background: rgba(8, 12, 22, 0.88) !important;
              border-color: rgba(255,255,255,0.14) !important;
            }

          }
        `}</style>

        <div
          className={[
            isWideBoard ? "max-w-[104rem]" : "max-w-6xl",
            "ui-stack relative z-10 mx-auto px-3 sm:px-6 py-5 pb-24 sm:py-6 sm:pb-6 space-y-6 min-w-0 overflow-x-hidden",
          ].join(" ")}
        >
          {/* Header */}
          <header className="space-y-4">
            <div className="ui-banner relative overflow-hidden rounded-[2rem] stack-surface border border-white/10 shadow-2xl shadow-black/20">
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-cover bg-center opacity-35"
                style={{
                  backgroundColor: "var(--stack-custom-banner-base, #03060e)",
                  backgroundImage: bannerImageUrl
                    ? `url(${JSON.stringify(bannerImageUrl)})`
                    : "var(--stack-custom-banner-image, none)",
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-r from-black/72 via-black/38 to-transparent pointer-events-none" />
              <div className="ui-mast relative">
                <Link href="/" className="ui-brand" aria-label="Stack home"><StackMark/><h1>Stack</h1></Link>
                <div className="ui-totals">
                  <span><b>{items.length}</b> titles</span>
                  <span><b>{libraryCounts.completed??0}</b> completed</span>
                  <span><b>{friendsList.length}</b> friends</span>
                </div>

                <div className="ui-account">
                  <div style={{color:/^(Saved|Loaded)$/.test(saveStatus)?"#6ee7b7":undefined}} role="status">{saveStatus==="Saved"?"✓ Saved":saveStatus}</div>
                  {userId ? (
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="text-xs px-3 py-2 rounded-xl bg-black/25 border border-white/10 hover:bg-white/10 text-neutral-300"
                    >
                      Log out
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            <StackNavigation main={navMain} actions={navActions} view={view} counts={libraryCounts}/>
          </header>

          {/* STATS PAGE */}
          {view === "stats" ? (
            <div className="space-y-6 max-w-6xl mx-auto">
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 text-center sm:text-left">
                <div>
                  <div className="text-2xl font-semibold tracking-tight">Stats</div>






                </div>

                {statsSection!=="Annual recap"&&<div className="grid grid-cols-2 gap-3 w-full sm:w-80">
                  <Select label="Year" value={selectedYear} onChange={setStatsMonth}
                    options={[{value:"all",label:"All years"},...statsPeriods.years.map(value=>({value,label:value}))]} />
                  <Select label="Month" value={period} onChange={setStatsMonth}
                    options={[{value:selectedYear,label:"All months"},...statsPeriods.months
                      .filter(m=>selectedYear==="all" || m.startsWith(selectedYear))
                      .map(value=>({value,label:value}))]} />
                </div>}
              </div>
<div className="ui-options flex flex-wrap">{["Overview","Annual recap","Insights"].map(n=><button type="button" key={n} aria-pressed={statsSection===n} onClick={()=>setStatsSection(n)}>{n}</button>)}</div>

                  <details className="rounded-xl border border-neutral-800 bg-neutral-950/40 px-3 py-2">
                    <summary className="cursor-pointer select-none text-xs text-neutral-300">
                      Formats · {excludeTypes.size ? (6-excludeTypes.size)+" selected" : "All"}
                    </summary>

                    <div className="text-xs text-neutral-400 mt-3">Choose formats to include</div>
                    <div className="flex flex-wrap gap-2 mt-2">
                      {(
                        ["movie", "tv", "anime", "manga", "book", "game"] as MediaType[]
                      ).map((t) => (
                        <button
                          key={t}
                          type="button"
                          aria-pressed={!excludeTypes.has(t)} style={{minHeight:44}} onClick={() => toggleExclude(t)}
                          className={`px-3 py-1 rounded-xl border text-xs ${
                            excludeTypes.has(t)
                              ? "bg-red-500/15 border-red-500/20"
                              : "bg-white/5 border-white/10 hover:bg-white/10"
                          }`}
                        >
                          {excludeTypes.has(t)
                            ? `Excluded: ${TYPE_LABEL[t]}`
                            : TYPE_LABEL[t]}
                        </button>
                      ))}
                    </div>
                  </details>

{statsSection==="Overview"&&(              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-4 overview-cards">
                <StatCard
                  title="Total entries"
                  value={statsItems.length.toString()}
                  sub={`${statusCounts.completed} completed`}
                />
                <StatCard
                  title="Completed"
                  value={totalCompleted.toString()}
                  sub={period==="all"?"All time":period}
                />
                <StatCard
                  title="Logged time"
                  value={minutesLabel(totalRuntimeMinutesCompleted)}
                  sub={`${Math.round(totalRuntimeMinutesCompleted)} min · completed entries`}
                />
                <StatCard title="Average rating" value={meanRating===null?"—":meanRating.toFixed(2)+" / 10"}
                  sub={ratedCount+" rated completions"} />
                <StatCard
                  title="Repeat logs"
                  value={`${rewatchTotals.rewatches}`}
                  sub={`${rewatchTotals.itemsRewatched} items`}
                />
                <StatCard
                  title="Friends"
                  value={friendsList.length.toString()}
                  sub={`All time · ${outgoingRequests.length} pending`}
                />
              </div>) }
{(statsSection==="Overview"||statsSection==="Annual recap")&&<>
  {timing.busy&&<div role="status" className="text-sm text-emerald-300">Checking episode lengths… Totals are provisional.</div>}
  {!timing.busy&&timing.failed>0&&<button onClick={timing.retry} className="text-sm rounded-xl p-3 border border-white/15">{timing.failed} runtime lookups failed. Retry</button>}
  <LibraryCharts annual={statsSection==="Annual recap"} key={statsSection+period} period={statsSection==="Annual recap"?"all":period} points={completedPoints} filtered={periodPoints}/>
</>}
{statsSection==="Insights"&& <div className="insights space-y-4">
                <Panel
                  title="Highlights"
                  right={<span className="text-xs text-neutral-500">All-time activity</span>}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <MiniStat
                      label="Best month (last 12 months)"
                      value={`${bestMonth.label}`}
                      sub={`${bestMonth.count} completed`}
                    />
                    <MiniStat
                      label="Current streak"
                      value={`${completionStreak.current} days`}
                      sub={`Longest: ${completionStreak.longest}`}
                    />
                    <MiniStat
                      label="Top game"
                      value={gameHoursStats.topGameTitle}
                      sub={`${gameHoursStats.topGameHours.toFixed(1)}h`}
                    />
                    <MiniStat
                      label="Avg game hours"
                      value={`${gameHoursStats.avgHours.toFixed(1)}h`}
                      sub={`Total: ${gameHoursStats.totalHours.toFixed(1)}h`}
                    />
                  </div>

                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <MiniStat
                      label={`Top genre this year (${yearGenreCompare.year})`}
                      value={yearGenreCompare.thisYearTop.tag}
                      sub={`${yearGenreCompare.thisYearTop.count}`}
                    />
                    <MiniStat
                      label={`Top genre last year (${yearGenreCompare.year - 1})`}
                      value={yearGenreCompare.lastYearTop.tag}
                      sub={`${yearGenreCompare.lastYearTop.count}`}
                    />
                    <MiniStat
                      label="Most repeats (all time)"
                      value={mostRewatchedItem.title}
                      sub={`${mostRewatchedItem.count}`}
                    />
                  </div>
                </Panel>


              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <Panel
                  title={period==="all"?"Status breakdown":"Status · "+period}
                  right={<span className="text-xs text-neutral-500">{statsItems.length} total</span>}
                >
                  <div className="space-y-2 text-sm">
                    <BarRow
                      label="Completed"
                      value={statusCounts.completed}
                      total={statsItems.length || 1}
                    />
                    <BarRow
                      label="In Progress"
                      value={statusCounts.in_progress}
                      total={statsItems.length || 1}
                    />
                    <BarRow
                      label="Planned"
                      value={statusCounts.planned}
                      total={statsItems.length || 1}
                    />
                    <BarRow
                      label="Dropped"
                      value={statusCounts.dropped}
                      total={statsItems.length || 1}
                    />
                  </div>


                </Panel>

                <Panel title="Genres (completed)" className="lg:col-span-2">
                  {genreCounts.length ? (
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-center gap-6">
                      <PieChartSimple data={genreCounts} />
                      <div className="space-y-2 text-sm w-full">
                        {genreCounts.map((g, idx) => (
                          <div
                            key={g.label}
                            className="flex items-center justify-between gap-6"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              <span
                                className="h-3 w-3 rounded-full shrink-0 ring-1 ring-white/10"
                                style={{
                                  backgroundColor:
                                    PIE_COLORS[idx % PIE_COLORS.length],
                                }}
                                aria-hidden="true"
                              />
                              <div className="text-neutral-300 truncate">{g.label}</div>
                            </div>
                            <div className="text-neutral-400 tabular-nums">
                              {g.value}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-neutral-400">No genres yet.</div>
                  )}

                  <details className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950/40 px-3 py-2">
                    <summary className="cursor-pointer select-none text-xs text-neutral-300">
                      Top tags (completed)
                      <span className="text-neutral-500"> — click to expand</span>
                    </summary>

                    <div className="mt-3">
                      {topTags.length ? (
                        <div className="flex flex-wrap gap-2">
                          {topTags.map((t) => (
                            <div
                              key={t.tag}
                              className="px-3 py-1 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-neutral-200"
                              title={`${t.count} items`}
                            >
                              {t.tag}{" "}
                              <span className="text-neutral-500">({t.count})</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-xs text-neutral-400">No tags yet.</div>
                      )}
                    </div>
                  </details>
                </Panel>
              </div>

              <Panel
                title="Details"
                right={<span className="text-xs text-neutral-500"></span>}
              >
                <details className="rounded-xl border border-neutral-800 bg-neutral-950/40 px-3 py-2">
                  <summary className="cursor-pointer select-none text-xs text-neutral-300">
                    Type totals
                    <span className="text-neutral-500"> — click to expand</span>
                  </summary>

                  <div className="mt-3 space-y-2">
                    {typeCounts.length ? (
                      typeCounts.map((x) => (
                        <div
                          key={x.type}
                          className="flex items-center justify-between rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2"
                        >
                          <div className="text-sm text-neutral-200">
                            {TYPE_LABEL[x.type]}
                          </div>
                          <div className="text-sm text-neutral-300 tabular-nums">
                            {x.count}
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="text-xs text-neutral-400">No items yet.</div>
                    )}
                  </div>
                </details>

                <details className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950/40 px-3 py-2">
                  <summary className="cursor-pointer select-none text-xs text-neutral-300">
                    Average rating (completed by type)
                    <span className="text-neutral-500"> — click to expand</span>
                  </summary>

                  <div className="mt-3 grid sm:grid-cols-2 gap-2 text-sm text-neutral-300">
                    {avgByType.length ? (
                      avgByType.map((x) => (
                        <div
                          key={x.type}
                          className="rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-center"
                        >
                          <div className="text-xs text-neutral-400">
                            {TYPE_LABEL[x.type]}
                          </div>
                          <div>
                            {formatRatingValue(x.avg, settings.ratingFormat)}{" "}
                            <span className="text-xs text-neutral-500">
                              ({x.count} rated)
                            </span>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="text-xs text-neutral-400">
                        Rate some items to see averages.
                      </div>
                    )}
                  </div>
                </details>
              </Panel></div>}
            </div>
          ) : null}

          {/* ADD PAGE */}
          {view === "add" ? (
            <div className="ui-add rounded-3xl stack-accent ring-1 ring-white/10">
              <div className="px-4 sm:px-6 py-6 md:px-10 md:py-10 mx-auto max-w-3xl space-y-4">
                <div className="text-center">
                  <div className="text-2xl font-semibold tracking-tight">
                    Add to Stack
                  </div>
                  <div className="text-sm text-neutral-200/70 mt-1">
                    Search for a title or enter your own.
                  </div>
                </div>

                <form
                  onKeyDown={e=>{if(e.key==="Enter"&&e.target instanceof HTMLInputElement)e.preventDefault()}}
                  onSubmit={e=>e.preventDefault()}
                  className="bg-neutral-950/55 backdrop-blur-sm p-5 sm:p-7 rounded-2xl ring-1 ring-neutral-800/80 shadow-lg space-y-5"
                >
                  <div className="space-y-2">
                    <div className="relative">
                      {ghostTitle &&
                      normTitle(ghostTitle).startsWith(
                        normTitle(String(form.title || ""))
                      ) ? (
                        <div className="absolute inset-0 pointer-events-none flex items-center px-3 py-2">
                          <span className="text-transparent select-none">
                            {String(form.title || "")}
                          </span>
                          <span className="text-neutral-500/60 select-none">
                            {ghostTitle.slice(String(form.title || "").length)}
                          </span>
                        </div>
                      ) : null}

                      <input
                        aria-label="Title" enterKeyHint="search"
                        value={form.title || ""}
                        onChange={(e) => {
                          const v = e.target.value;
                          selection.current++;setApplying(false);setSuggestions([]);setGhostTitle("");setAutoTags([]);setForm({ ...form, title:v,posterUrl:undefined,runtime:undefined,releaseDate:undefined,bookKey:undefined,tmdbId:undefined,tmdbType:undefined,igdbId:undefined,anilistId:undefined });
                          setShowSuggest(true);
                        }}
                        onFocus={() => setShowSuggest(true)}
                        onBlur={() => {
                          window.setTimeout(() => setShowSuggest(false), 120);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Tab" && ghostTitle) {
                            e.preventDefault();
                            if(suggestions[0])void selectSuggestion(suggestions[0]);
                            setGhostTitle("");
                            setShowSuggest(false);
                            setSuggestions([]);
                            return;
                          }

                          if (showSuggest && suggestions.length) {
                            if (e.key === "ArrowDown") {
                              e.preventDefault();
                              setActiveSuggestIdx((i) =>
                                Math.min(suggestions.length - 1, i + 1)
                              );
                              return;
                            }
                            if (e.key === "ArrowUp") {
                              e.preventDefault();
                              setActiveSuggestIdx((i) => Math.max(0, i - 1));
                              return;
                            }
                            if (e.key === "Enter") {
                              if (
                                activeSuggestIdx >= 0 &&
                                activeSuggestIdx < suggestions.length
                              ) {
                                const s = suggestions[activeSuggestIdx];
                                if (s) {
                                  e.preventDefault();
                                  selectSuggestion(s);
                                }
                              }
                              return;
                            }
                            if (e.key === "Escape") {
                              setShowSuggest(false);
                              return;
                            }
                          }
                        }}
                        placeholder="Title"
                        className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-base sm:text-sm outline-none focus:border-neutral-500"
                      />

                      {closeMatches.length>0&&<div className="text-xs mt-2 text-emerald-200" role="status">In your library · {closeMatches.map(i=>i.title+" ("+i.status.replace("_"," ")+")").join(", ")}</div>}
                      {showSuggest && suggestions.length ? (
                        <div className="absolute z-30 mt-2 w-full rounded-2xl border border-neutral-800 bg-neutral-950 shadow-xl overflow-hidden">
                          <div className="px-3 py-2 text-[11px] text-neutral-500 border-b border-neutral-800">
                            Suggestions (↑/↓ + Enter) • Tab accepts ghost preview
                          </div>
                          <div className="max-h-64 overflow-auto">
                            {suggestions.map((s, idx) => (
                              <button
                                type="button"
                                key={s.key}
                                onMouseDown={(ev) => ev.preventDefault()}
                                onClick={() => selectSuggestion(s)}
                                className={[
                                  "w-full text-left px-3 py-2 flex items-center gap-3 border-b border-neutral-900/60",
                                  idx === activeSuggestIdx
                                    ? "bg-white/10"
                                    : "hover:bg-white/5",
                                ].join(" ")}
                              >
                                <div className="w-10 h-[60px] rounded-lg bg-neutral-900 border border-neutral-800 overflow-hidden shrink-0">
                                  {s.posterUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={s.posterUrl}
                                      alt=""
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <div className="w-full h-full grid place-items-center text-[10px] text-neutral-600">
                                      —
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="text-sm text-neutral-200 truncate">
                                    {s.title}
                                  </div>
                                  <div className="text-[11px] text-neutral-500">
                                    {s.provider.toUpperCase()}
                                    {s.subtitle ? ` • ${s.subtitle}` : ""}
                                  </div>
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>

                    {autofillStatus ? (
                      <div className="text-xs text-neutral-300">{autofillStatus}</div>
                    ) : null}
                    <div className="h-px bg-white/10" />
                    <div className="text-xs text-neutral-400 font-medium">Basics</div>
                  </div>

                  {(form.posterOverrideUrl || "").trim() ||
                  (form.posterUrl || "").trim() ? (
                    <div className="flex items-center gap-3 rounded-2xl bg-neutral-950 border border-neutral-800 p-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={
                          ((form.posterOverrideUrl || "").trim() ||
                            (form.posterUrl || "").trim()) as string
                        }
                        alt="Poster"
                        className="w-20 h-[120px] rounded-lg object-cover bg-neutral-900"
                      />
                      <div className="text-xs text-neutral-400">
                        Cover loaded • Tags:{" "}
                        {displayCombinedTags.slice(0, 4).join(", ") || "—"}
                      </div>
                      <div className="flex-1" />
                      <button
                        type="button"
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            posterUrl: "",
                            posterOverrideUrl: "",
                          }))
                        }
                        className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                      >
                        Remove cover
                      </button>
                    </div>
                  ) : null}

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    <Select
                      label="Type"
                      value={form.type || "movie"}
                      onChange={(v) => {
                        selection.current++;setApplying(false);
                        setSuggestions([]);
                        setGhostTitle("");
                        setActiveSuggestIdx(0);

                        setForm({
                          ...form,
                          type: v as MediaType,releaseDate:undefined,bookKey:undefined,
                          tmdbId: undefined,
                          tmdbType: undefined,
                          igdbId: undefined,
                          anilistId: undefined,
                          anilistType: undefined,
                          posterUrl: "",
                          runtime: undefined,
                        });

                        setAutoTags([]);
                        setAutofillStatus("");

                        setProgressTotalText((prev) => {
                          const nextType = v as MediaType;
                          if (nextType === "movie")
                            return prev.trim() === "" ? "1" : prev;
                          return prev;
                        });
                      }}
                      options={[
                        { value: "movie", label: "Movie" },
                        { value: "tv", label: "TV" },
                        { value: "anime", label: "Anime" },
                        { value: "manga", label: "Manga" },
                        { value: "book", label: "Book" },
                        { value: "game", label: "Game" },
                      ]}
                    />

                    <Select
                      label="Status"
                      value={form.status || "planned"}
                      onChange={(v) => setForm({ ...form, status: v as Status })}
                      options={[
                        { value: "completed", label: "Completed" },
                        { value: "in_progress", label: "In Progress" },
                        { value: "planned", label: "Planned" },
                        { value: "dropped", label: "Dropped" },
                      ]}
                    />

                    <TextNumberInput
                      label={`Rating (${ratingFormatLabel(settings.ratingFormat)})`}
                      value={ratingText}
                      onChange={setRatingText}
                      placeholder="—"
                      pattern={/^\d{0,2}(\.\d{0,1})?$/}
                        helper="Optional"
                    />
                  </div>

                    <details className="ui-fold"><summary>Progress, date and {terms(form.type).again.toLowerCase()}{form.type==="game"||form.type==="manga"||form.type==="book"?"s":"es"}</summary><div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <TextNumberInput
                      label="Progress current (optional)"
                      value={progressCurText}
                      onChange={setProgressCurText}
                      placeholder="—"
                      pattern={/^\d{0,6}$/}
                    />

                    <TextNumberInput
                      label="Progress total (optional)"
                      value={progressTotalText}
                      onChange={setProgressTotalText}
                      placeholder={form.type === "movie" ? "1" : "—"}
                      pattern={/^\d{0,6}$/}
                      helper={
                        form.type === "movie"
                          ? "Movies default to 1 total if left blank."
                          : form.type === "tv"
                          ? "Auto-fill tries to set episode count."
                          : form.type === "anime"
                          ? "Auto-fill tries to set episodes."
                          : form.type === "manga"
                          ? "Auto-fill tries chapters (or volumes)."
                          : undefined
                      }
                    />
                  </div>



                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Text
                      label={"Date "+terms(form.type).past+" (optional)"} min={form.releaseDate}
                      type="date"
                      value={String(form.dateFinished || "")}
                      onChange={(v) => setForm({ ...form, dateFinished: v })}
                      helper={form.releaseDate?"Released "+form.releaseDate:"If blank: Completed auto-sets to today."}
                    />

                    {String(form.title || "").trim().length > 0 ? (
                      <Text
                        label="Cover image URL (optional)"
                        value={String(form.posterOverrideUrl || "")}
                        onChange={(v) => setForm({ ...form, posterOverrideUrl: v })}
                        helper="Overrides auto-filled cover."
                      />
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <TextNumberInput
                      label="Count"
                      value={rewatchText}
                      onChange={(v) => {
                        if (!isRewatch) return;

                        if (v.trim() === "") {
                          setRewatchText("");
                          return;
                        }

                        const n = Math.floor(Number(v));
                        if (!Number.isFinite(n)) return;

                        const clamped = Math.max(1, Math.min(999, n));
                        setRewatchText(String(clamped));
                        lastRewatchOnRef.current = String(clamped);
                      }}
                      placeholder="1"
                      pattern={/^\d{0,3}$/}
                      disabled={!isRewatch}
                      helper={isRewatch ? terms(form.type).again+" count (min 1)." : "Enable "+terms(form.type).again+" to edit."}
                    />

                    <label className="block">
                      <div className="text-xs text-neutral-400 mb-1">{terms(form.type).again}</div>
                      <Toggle
                        label={terms(form.type).again}
                        checked={isRewatch}
                        onChange={(nextOn) => {
                          setIsRewatch(nextOn);

                          if (nextOn) {
                            setRewatchText((prev) => {
                              const restored = (lastRewatchOnRef.current || "1").trim();
                              if (prev.trim() === "" || Number(prev) === 0)
                                return restored;
                              return prev;
                            });
                          } else {
                            const n = Math.floor(Number(rewatchText));
                            if (Number.isFinite(n) && n > 0)
                              lastRewatchOnRef.current = String(n);
                            setRewatchText("0");
                          }
                        }}
                      />
                    </label>
                  </div>

                    </div></details>
                    <details className="ui-fold"><summary>Tags, friends and notes</summary><div className="space-y-4">
                  <TagEditor
                    autoTags={autoTags}
                    manualTags={manualTags}
                    onChangeManual={setManualTags}
                    helper="Auto-filled genres show below; add your own tags too."
                  />

                  {friendsList.length ? (
                    <div className="space-y-2">
                      <div className="text-xs text-neutral-400">
                        With friends (optional)
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {friendsList.map((f) => {
                          const selected = selectedFriendIds.includes(f.friend_id);
                          return (
                            <button
                              key={f.friend_id}
                              type="button"
                              onClick={() => toggleSelectedFriend(f.friend_id)}
                              className={[
                                "px-3 py-2 rounded-xl border text-xs transition touch-manipulation",
                                selected
                                  ? "bg-emerald-500/15 border-emerald-500/25 text-neutral-100"
                                  : "bg-white/5 border-white/10 hover:bg-white/10 text-neutral-300",
                              ].join(" ")}
                              aria-pressed={selected}
                            >
                              {selected ? "Added: " : "Add: "}
                              {friendsNameById.get(f.friend_id) ??
                                f.friend?.username ??
                                f.friend_id}
                            </button>
                          );
                        })}
                      </div>
                      <div className="text-[11px] text-neutral-500">
                      </div>
                    </div>
                  ) : null}

                  <TextArea
                    label="Notes"
                    value={String(form.notes || "")}
                    onChange={(v) => setForm({ ...form, notes: v })}
                    placeholder="Anything you want to remember"
                  />

                    </div></details>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button" disabled={adding||applying||!form.title?.trim()} onClick={addItem}
                      className="px-4 py-2 rounded-xl stack-good hover:opacity-95"
                    >
                      {adding?"Checking date…":applying?"Loading details…":"Add to Stack"}
                    </button>

                  </div>
                </form>




























































              </div>
            </div>
          ) : null}

          {/* FRIENDS PAGE */}
          {view === "friends" ? (
            <div className="ui-friends space-y-5 max-w-6xl mx-auto">
              {!selectedFriendProfile&&<section className="stack-surface rounded-3xl p-5 space-y-2">
                <h2 className="text-xl font-semibold break-words">{settings.displayName?.trim()||settings.usernameTag||"Your profile"}</h2>
                {!!profilePicks.length&&<div className="flex gap-2 overflow-x-auto py-2" aria-label="Favorite titles">{profilePicks.map(i=>
                  <button key={i.id} className="shrink-0 overflow-hidden w-20 sm:w-24 aspect-[2/3]" onClick={()=>{clearStackFilters();setQuery(i.title);window.history.pushState(null,"","/");window.scrollTo(0,0)}}>
                    <Image unoptimized width={192} height={288} className="w-full h-full object-cover" src={i.posterOverrideUrl||i.posterUrl||""} alt={i.title} loading="lazy" decoding="async"/>
                  </button>)}</div>}
                {settings.profileBio&&<p className="text-sm break-words">{settings.profileBio}</p>}
                <div className="ui-options">
                  <button onClick={()=>{clearStackFilters();setFavoriteOnly(true);window.history.pushState(null,"","/");window.scrollTo(0,0)}}>Favorites</button>
                  <button onClick={()=>{setSettingsTab("profile");window.history.pushState(null,"","/settings");window.scrollTo(0,0)}}>Edit profile</button>
                </div>
              </section>}
<details onToggle={e=>showLists(e.currentTarget.open)}><summary className="cursor-pointer stack-surface rounded-xl p-3">Shared watchlists</summary>{listsOpen&&userId&&cloudLoaded&&loadedUserId===userId&&<Lists key={userId} user={userId} items={items} shared={true} friends={friendsList.map(f=>({id:f.friend_id,name:friendsNameById.get(f.friend_id)??f.friend?.username??"Friend"}))}/>}</details>
              {selectedFriendProfile ? (
                <div className="space-y-5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFriendProfileId(null);
                      setFriendProfileQuery("");
                      setFriendProfileView("all");
                      setFriendProfileMobileTab("profile");
                    }}
                    className="inline-flex items-center gap-2 text-sm px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-neutral-300"
                  >
                    <span aria-hidden="true">←</span>
                    Back to friends
                  </button>

                  <div className="relative overflow-hidden rounded-[2rem] stack-accent border border-white/10 shadow-2xl shadow-black/20">
                    <div className="absolute inset-0 bg-gradient-to-br from-white/[0.07] via-transparent to-black/20 pointer-events-none" />

                    <div className="relative p-5 sm:p-8">
                      <div className="flex flex-col md:flex-row md:items-center gap-5">
                        <div className="h-20 w-20 sm:h-24 sm:w-24 rounded-[1.75rem] stack-surface border border-white/15 grid place-items-center text-2xl sm:text-3xl font-semibold text-neutral-100 shrink-0 shadow-xl">
                          {friendInitials(
                            selectedFriendProfile.settings.displayName?.trim() ||
                              selectedFriendProfile.display.primary
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="text-xs uppercase tracking-[0.18em] text-neutral-400">
                            Friend profile
                          </div>

                          <h2 className="text-2xl sm:text-3xl font-semibold text-neutral-50 mt-1 truncate">
                            {selectedFriendProfile.settings.displayName?.trim() ||
                              selectedFriendProfile.display.baseName}
                          </h2>

                          <div className="text-sm text-neutral-400 mt-1 truncate">
                            {selectedFriendProfile.display.idTag ||
                              (selectedFriendProfile.friend.friend?.username
                                ? `@${selectedFriendProfile.friend.friend.username}`
                                : selectedFriendProfile.id)}
                          </div>

                          <div className="flex flex-wrap gap-2 mt-4">
                            <span className="px-3 py-1.5 rounded-xl bg-black/20 border border-white/10 text-xs text-neutral-200">
                              {selectedFriendProfileStats.total} visible
                            </span>

                            <span className="px-3 py-1.5 rounded-xl bg-black/20 border border-white/10 text-xs text-neutral-200">
                              {selectedFriendProfileStats.completed} completed
                            </span>

                            <span className="px-3 py-1.5 rounded-xl bg-black/20 border border-white/10 text-xs text-neutral-200">
                              {selectedFriendProfileStats.inProgress} active
                            </span>
                          </div>
                        </div>

                        <div className="w-full md:w-64 space-y-2">
                          <label className="block">
                            <div className="text-[11px] text-neutral-400 mb-1">
                              Your nickname for this friend
                            </div>

                            <input
                              value={
                                settings.friendNicknames?.[
                                  selectedFriendProfile.id
                                ] ?? ""
                              }
                              onChange={(e) =>
                                updateFriendNickname(
                                  selectedFriendProfile.id,
                                  e.target.value
                                )
                              }
                              placeholder="Optional nickname"
                              className="w-full rounded-xl bg-black/20 border border-white/10 px-3 py-2 text-sm outline-none focus:border-neutral-500"
                            />
                          </label>

                          <button
                            type="button"
                            onClick={() => removeFriend(selectedFriendProfile.id)}
                            className="w-full text-xs px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/20 hover:bg-red-500/20 text-neutral-200"
                          >
                            Remove friend
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-2xl stack-surface border border-white/10 p-2">
                    {[
                      { id: "profile" as const, label: "Overview" },
                      { id: "library" as const, label: "Library" },
                      { id: "stats" as const, label: "Compare" },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFriendProfileMobileTab(tab.id)}
                        aria-pressed={friendProfileMobileTab===tab.id}
                        className={[
                          "min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm transition",
                          friendProfileMobileTab === tab.id
                            ? "bg-white/15 border-white/25 text-neutral-50 shadow-inner"
                            : "bg-white/[0.035] border-white/10 text-neutral-400 hover:bg-white/10 hover:text-neutral-200",
                        ].join(" ")}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {friendProfileMobileTab === "profile" ? (
                    <div className="space-y-5">
                      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                        <MiniStat
                          label="Visible"
                          value={String(selectedFriendProfileStats.total)}
                          sub="public items"
                        />

                        <MiniStat
                          label="Completed"
                          value={String(selectedFriendProfileStats.completed)}
                          sub="finished"
                        />

                        <MiniStat
                          label="In progress"
                          value={String(selectedFriendProfileStats.inProgress)}
                          sub="active"
                        />

                        <MiniStat
                          label="Average"
                          value={
                            selectedFriendProfile.settings.showRatingsToFriends ===
                            false
                              ? "Hidden"
                              : formatRatingValue(
                                  selectedFriendProfileStats.avgRating,
                                  settings.ratingFormat
                                )
                          }
                          sub="rating"
                        />

                        <MiniStat
                          label="Top genre"
                          value={
                            selectedFriendProfile.settings.showTagsToFriends ===
                            false
                              ? "Hidden"
                              : selectedFriendProfileStats.topGenre
                          }
                          sub={
                            selectedFriendProfile.settings.showTagsToFriends ===
                            false
                              ? "private"
                              : `${selectedFriendProfileStats.topGenreCount} items`
                          }
                        />
                      </div>

                      <Panel title="About">
                        <div className="text-sm text-neutral-300 whitespace-pre-wrap leading-relaxed">
                          {selectedFriendProfile.settings
                            .showProfileBioToFriends === false
                            ? "This friend keeps their profile bio private."
                            : selectedFriendProfile.settings.profileBio?.trim() ||
                              "No profile bio yet."}
                        </div>
                      </Panel>

                      <Panel
                        title="In progress"
                        right={
                          <span className="text-xs text-neutral-500">
                            {selectedFriendActiveItems.length
                              ? `${selectedFriendActiveItems.length} shown`
                              : "Nothing active"}
                          </span>
                        }
                      >
                        {selectedFriendActiveItems.length ? (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {selectedFriendActiveItems.map((item) => (
                              <FriendReadOnlyCard
                                key={`active:${item.id}`}
                                item={item}
                                ratingFormat={settings.ratingFormat ?? "ten"}
                                privacy={profilePrivacyFromSettings(
                                  selectedFriendProfile.settings
                                )}
                              />
                            ))}
                          </div>
                        ) : (
                          <EmptyState
                            title="Nothing in progress"
                            message="This friend does not currently have any visible media marked In Progress."
                          />
                        )}
                      </Panel>

                      <Panel title="Recently updated">
                        {selectedFriendRecentItems.length ? (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {selectedFriendRecentItems.map((item) => (
                              <FriendReadOnlyCard
                                key={`recent:${item.id}`}
                                item={item}
                                ratingFormat={settings.ratingFormat ?? "ten"}
                                privacy={profilePrivacyFromSettings(
                                  selectedFriendProfile.settings
                                )}
                              />
                            ))}
                          </div>
                        ) : (
                          <EmptyState
                            title="No visible activity yet"
                            message="When this friend adds public media, it will appear here."
                          />
                        )}
                      </Panel>
                    </div>
                  ) : null}

                  {friendProfileMobileTab === "library" ? (
                    <div className="space-y-4">
                      <Panel title="Library">
                        <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
                          <button
                            type="button"
                            onClick={() => setFriendProfileView("all")}
                            className={[
                              "shrink-0 px-3 py-2 rounded-xl border text-xs transition",
                              friendProfileView === "all"
                                ? "bg-white/15 border-white/25"
                                : "bg-white/5 border-white/10 hover:bg-white/10",
                            ].join(" ")}
                          >
                            All
                          </button>

                          {STATUSES.map((status) => (
                            <button
                              key={status.id}
                              type="button"
                              onClick={() => setFriendProfileView(status.id)}
                              className={[
                                "shrink-0 px-3 py-2 rounded-xl border text-xs transition",
                                friendProfileView === status.id
                                  ? "bg-white/15 border-white/25"
                                  : "bg-white/5 border-white/10 hover:bg-white/10",
                              ].join(" ")}
                            >
                              {status.label}
                            </button>
                          ))}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_220px] lg:grid-cols-[minmax(0,1fr)_220px_auto] gap-3 items-end mt-4">
                          <label className="block">
                            <div className="text-xs text-neutral-400 mb-1">
                              Search this library
                            </div>

                            <input
                              value={friendProfileQuery}
                              onChange={(e) =>
                                setFriendProfileQuery(e.target.value)
                              }
                              placeholder="Search titles, visible notes, or tags..."
                              className="w-full h-[42px] rounded-xl bg-neutral-950 border border-neutral-800 px-3 text-base sm:text-sm outline-none focus:border-neutral-500"
                            />
                          </label>

                          <Select
                            label="Sort"
                            value={friendProfileSortMode.startsWith("rating")&&!profilePrivacyFromSettings(selectedFriendProfile.settings).showRatings?"newest":friendProfileSortMode}
                            onChange={(v) =>
                              setFriendProfileSortMode(v as SortMode)
                            }
                            options={[
                              { value: "updated", label: "Last updated" },
                              { value: "newest", label: "Newest first" },
                              { value: "oldest", label: "Oldest first" },
                              { value: "title", label: "Title (A–Z)" },
                              {
                                value: "rating_high",
                                label: "Rating (high → low)",
                              },
                              {
                                value: "rating_low",
                                label: "Rating (low → high)",
                              },
                              {
                                value: "favorites",
                                label: "Favorites first",
                              },
                            ].filter(option=>!option.value.startsWith("rating")||profilePrivacyFromSettings(selectedFriendProfile.settings).showRatings)}
                          />

                          <Select label="Format" value={friendFormat} onChange={setFriendFormat} options={[{value:"all",label:"All formats"},...Object.entries(TYPE_LABEL).map(([value,label])=>({value,label}))]} />
                          <Select label="View" value={friendLayout} onChange={setFriendLayout} options={[{value:"poster",label:"Posters"},{value:"list",label:"List"},{value:"board",label:"Board"}]}/>
                        </div>
                      </Panel>

                      {friendProfileFilteredItems.length ? (
                        friendLayout==="poster" ? <div className="stack-poster-grid">{friendProfileFilteredItems.map(item=>
                          <FriendReadOnlyCard key={item.id} poster item={item} ratingFormat={settings.ratingFormat??"ten"} privacy={profilePrivacyFromSettings(selectedFriendProfile.settings)}/>)}</div> :
                        friendLayout==="board" ? (
                          <FriendReadOnlyBoardView
                            items={friendProfileFilteredItems}
                            ratingFormat={settings.ratingFormat ?? "ten"}
                            privacy={profilePrivacyFromSettings(
                              selectedFriendProfile.settings
                            )}
                          />
                        ) : (
                          <div className="space-y-6">
                            {(friendProfileView === "all"
                              ? STATUSES.map((status) => ({
                                  ...status,
                                  items: friendProfileByStatus[status.id],
                                }))
                              : [
                                  {
                                    id: friendProfileView,
                                    label:
                                      STATUSES.find(
                                        (status) =>
                                          status.id === friendProfileView
                                      )?.label ?? "Items",
                                    items: friendProfileFilteredItems,
                                  },
                                ]
                            ).map((section) =>
                              section.items.length ? (
                                <section
                                  key={section.id}
                                  className="space-y-3"
                                >
                                  <div className="flex items-center justify-between gap-3">
                                    <h3 className="text-sm font-medium text-neutral-300">
                                      {section.label}
                                    </h3>

                                    <span className="text-xs text-neutral-600">
                                      {section.items.length}
                                    </span>
                                  </div>

                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    {section.items.map((item) => (
                                      <FriendReadOnlyCard
                                        key={item.id}
                                        item={item}
                                        ratingFormat={
                                          settings.ratingFormat ?? "ten"
                                        }
                                        privacy={profilePrivacyFromSettings(
                                          selectedFriendProfile.settings
                                        )}
                                      />
                                    ))}
                                  </div>
                                </section>
                              ) : null
                            )}
                          </div>
                        )
                      ) : (
                        <EmptyState
                          title="Nothing matches"
                          message="Try another search or status. Private media always remains hidden."
                        />
                      )}
                    </div>
                  ) : null}

                  {friendProfileMobileTab === "stats" ? (
                    <div className="space-y-5">
                      <Panel
                        title="Your overlap"
                        right={
                          <span className="text-xs text-neutral-500">
                            Visible media only
                          </span>
                        }
                      >
                        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                          <MiniStat
                            label="Both completed"
                            value={String(
                              selectedFriendComparison.bothCompleted
                            )}
                            sub="same titles"
                          />

                          <MiniStat
                            label="Both planned"
                            value={String(
                              selectedFriendComparison.bothPlanned
                            )}
                            sub="same titles"
                          />

                          <MiniStat
                            label="Both active"
                            value={String(
                              selectedFriendComparison.bothInProgress
                            )}
                            sub="in progress"
                          />

                          <MiniStat
                            label="Shared genres"
                            value={selectedFriendComparison.sharedTopTags}
                            sub="top overlap"
                          />

                          <MiniStat
                            label="Their top type"
                            value={selectedFriendComparison.friendTopType}
                            sub="visible library"
                          />
                        </div>
                    <details className="ui-fold mt-3"><summary>Shared titles ({selectedFriendComparison.mutual.length})</summary>
                      <div className="ui-mutual">{selectedFriendComparison.mutual.map(i=><span key={i.id}>{i.title} <small>{TYPE_LABEL[i.type]}</small></span>)}
                        {!selectedFriendComparison.mutual.length && <p>No shared visible titles yet.</p>}
                      </div>
                    </details>
                      </Panel>

                      <Panel title="Their Stack">
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                          <MiniStat
                            label="Completed"
                            value={String(
                              selectedFriendProfileStats.completed
                            )}
                          />

                          <MiniStat
                            label="In progress"
                            value={String(
                              selectedFriendProfileStats.inProgress
                            )}
                          />

                          <MiniStat
                            label="Planned"
                            value={String(
                              selectedFriendProfileStats.planned
                            )}
                          />

                          <MiniStat
                            label="Dropped"
                            value={String(
                              selectedFriendProfileStats.dropped
                            )}
                          />
                        </div>

                        <div className="text-xs text-neutral-500 mt-4">
                          Comparisons only use media you are allowed to see.
                        </div>
                      </Panel>
                    </div>
                  ) : null}
                </div>
              ) : (
                <>
                  <div className="relative overflow-hidden rounded-[2rem] stack-accent border border-white/10 shadow-2xl shadow-black/20">
                    <div className="absolute inset-0 bg-gradient-to-br from-white/[0.07] via-transparent to-black/20 pointer-events-none" />

                    <div className="relative p-5 sm:p-8">
                      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-5">
                        <div>
                          <div className="text-xs uppercase tracking-[0.2em] text-neutral-400">
                            Your circle
                          </div>

                          <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-neutral-50 mt-1">
                            Friends
                          </h2>

                          <p className="text-sm text-neutral-400 mt-2 max-w-xl">
                            Find friends info here
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={refreshFriendsPage}
                          disabled={friendsRefreshing}
                          className={[
                            "self-start md:self-auto text-xs px-4 py-2.5 rounded-xl border transition",
                            friendsRefreshing
                              ? "bg-white/5 border-white/10 text-neutral-500 cursor-wait"
                              : "bg-white/10 border-white/15 hover:bg-white/15 text-neutral-200",
                          ].join(" ")}
                        >
                          {friendsRefreshing ? "Refreshing…" : "↻ Refresh"}
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2 sm:gap-3 mt-6">
                        <div className="rounded-2xl bg-black/20 border border-white/10 px-3 py-3 sm:px-4 sm:py-4">
                          <div className="text-xl sm:text-2xl font-semibold text-neutral-100">
                            {friendsList.length}
                          </div>
                          <div className="text-[10px] sm:text-xs text-neutral-500 mt-1">
                            Friends
                          </div>
                        </div>

                        <div className="rounded-2xl bg-black/20 border border-white/10 px-3 py-3 sm:px-4 sm:py-4">
                          <div className="text-xl sm:text-2xl font-semibold text-neutral-100">
                            {incomingRequests.length}
                          </div>
                          <div className="text-[10px] sm:text-xs text-neutral-500 mt-1">
                            Incoming
                          </div>
                        </div>

                        <div className="rounded-2xl bg-black/20 border border-white/10 px-3 py-3 sm:px-4 sm:py-4">
                          <div className="text-xl sm:text-2xl font-semibold text-neutral-100">
                            {outgoingRequests.length}
                          </div>
                          <div className="text-[10px] sm:text-xs text-neutral-500 mt-1">
                            Sent
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="stack-surface rounded-3xl border border-white/10 p-4 sm:p-6">
                    <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-4 lg:items-end">
                      <div>
                        <div className="text-sm font-medium text-neutral-100">
                          Find someone
                        </div>

                        <div className="text-xs text-neutral-500 mt-1">
                          Search by their Stack username or display name.
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          value={inputUsername}
                          onChange={(e) => setInputUsername(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void sendFriendRequest();
                            }
                          }}
                          placeholder="Username or display name"
                          className="flex-1 min-h-[44px] rounded-xl bg-neutral-950 border border-neutral-800 px-3 text-base sm:text-sm outline-none focus:border-neutral-500"
                        />

                        <button
                          type="button"
                          onClick={sendFriendRequest}
                          disabled={!inputUsername.trim()}
                          className={[
                            "min-h-[44px] px-5 rounded-xl border text-sm transition",
                            inputUsername.trim()
                              ? "stack-good hover:opacity-95 text-neutral-100"
                              : "bg-white/5 border-white/10 text-neutral-600 cursor-not-allowed",
                          ].join(" ")}
                        >
                          Send request
                        </button>
                      </div>
                    </div>

                    {friendStatus ? (
                      <div className="mt-3 rounded-xl bg-white/[0.035] border border-white/10 px-3 py-2 text-xs text-neutral-300">
                        {friendStatus}
                      </div>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-2xl stack-surface border border-white/10 p-2">
                    <button
                      type="button"
                      onClick={() => setFriendsTab("friends")}
                      className={[
                        "min-h-[44px] rounded-xl border text-sm transition",
                        friendsTab === "friends"
                          ? "bg-white/15 border-white/25 text-neutral-50"
                          : "bg-white/[0.035] border-white/10 text-neutral-400 hover:bg-white/10",
                      ].join(" ")}
                    >
                      Friends
                      <span className="ml-2 text-xs text-neutral-500">
                        {friendsList.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setFriendsTab("requests")}
                      className={[
                        "min-h-[44px] rounded-xl border text-sm transition",
                        friendsTab === "requests"
                          ? "bg-white/15 border-white/25 text-neutral-50"
                          : "bg-white/[0.035] border-white/10 text-neutral-400 hover:bg-white/10",
                      ].join(" ")}
                    >
                      Requests
                      <span className="ml-2 text-xs text-neutral-500">
                        {incomingRequests.length + outgoingRequests.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setFriendsTab("activity")}
                      className={[
                        "min-h-[44px] rounded-xl border text-sm transition",
                        friendsTab === "activity"
                          ? "bg-white/15 border-white/25 text-neutral-50"
                          : "bg-white/[0.035] border-white/10 text-neutral-400 hover:bg-white/10",
                      ].join(" ")}
                    >
                      Activity
                      <span className="ml-2 text-xs text-neutral-500">
                        {friendOnlyActivity.length}
                      </span>
                    </button>
                  </div>

                  {friendsTab === "friends" ? (
                    <div className="space-y-4">
                      <label className="block">
                        <div className="text-xs text-neutral-400 mb-1">
                          Search your friends
                        </div>

                        <input
                          value={friendsQuery}
                          onChange={(e) => setFriendsQuery(e.target.value)}
                          placeholder="Search by name or username..."
                          className="w-full h-[44px] rounded-xl bg-neutral-950 border border-neutral-800 px-3 text-base sm:text-sm outline-none focus:border-neutral-500"
                        />
                      </label>

                      {filteredFriendsList.length ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {filteredFriendsList.map((f) => {
                            const display = getFriendDisplay(
                              f.friend_id,
                              f.friend
                            );

                            const summary = friendSummaryById.get(f.friend_id);

                            return (
                              <div
                                key={f.friend_id}
                                className="group stack-surface rounded-3xl border border-white/10 p-4 sm:p-5 transition hover:border-white/20 hover:-translate-y-0.5"
                              >
                                <div className="flex items-start gap-4">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedFriendProfileId(f.friend_id);
                                      setFriendProfileView("all");
                                      setFriendProfileQuery("");
                                      setFriendProfileMobileTab("profile");
                                    }}
                                    className="h-14 w-14 rounded-2xl stack-accent border border-white/10 grid place-items-center text-lg font-semibold text-neutral-100 shrink-0"
                                    aria-label={`Open ${display.primary}'s profile`}
                                  >
                                    {friendInitials(display.primary)}
                                  </button>

                                  <div className="min-w-0 flex-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedFriendProfileId(f.friend_id);
                                        setFriendProfileView("all");
                                        setFriendProfileQuery("");
                                        setFriendProfileMobileTab("profile");
                                      }}
                                      className="block max-w-full text-left"
                                    >
                                      <div className="text-base font-semibold text-neutral-100 truncate group-hover:text-white">
                                        {display.primary}
                                      </div>

                                      <div className="text-xs text-neutral-500 mt-0.5 truncate">
                                        {display.idTag ||
                                          (f.friend?.username
                                            ? `@${f.friend.username}`
                                            : display.secondary)}
                                      </div>
                                    </button>

                                    {settings.friendNicknames?.[f.friend_id] ? (
                                      <div className="text-[10px] text-emerald-300/70 mt-1">
                                        Custom nickname
                                      </div>
                                    ) : null}
                                  </div>
                                </div>

                                <div className="grid grid-cols-3 gap-2 mt-4">
                                  <div className="rounded-xl bg-black/20 border border-white/10 px-2 py-2 text-center">
                                    <div className="text-sm font-medium text-neutral-200">
                                      {summary?.visible ?? 0}
                                    </div>
                                    <div className="text-[10px] text-neutral-600">
                                      Visible
                                    </div>
                                  </div>

                                  <div className="rounded-xl bg-black/20 border border-white/10 px-2 py-2 text-center">
                                    <div className="text-sm font-medium text-neutral-200">
                                      {summary?.completed ?? 0}
                                    </div>
                                    <div className="text-[10px] text-neutral-600">
                                      Finished
                                    </div>
                                  </div>

                                  <div className="rounded-xl bg-black/20 border border-white/10 px-2 py-2 text-center">
                                    <div className="text-sm font-medium text-neutral-200">
                                      {summary?.active ?? 0}
                                    </div>
                                    <div className="text-[10px] text-neutral-600">
                                      Active
                                    </div>
                                  </div>
                                </div>

                                <div className="mt-4 min-h-[40px]">
                                  {summary?.latest ? (
                                    <>
                                      <div className="text-[10px] uppercase tracking-wide text-neutral-600">
                                        Latest update
                                      </div>

                                      <div className="text-xs text-neutral-300 mt-1 truncate">
                                        {summary.latest.title}
                                        <span className="text-neutral-600">
                                          {" "}
                                          • {TYPE_LABEL[summary.latest.type]}
                                        </span>
                                      </div>
                                    </>
                                  ) : (
                                    <div className="text-xs text-neutral-600">
                                      No visible activity yet.
                                    </div>
                                  )}
                                </div>

                                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 mt-4">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedFriendProfileId(f.friend_id);
                                      setFriendProfileView("all");
                                      setFriendProfileQuery("");
                                      setFriendProfileMobileTab("profile");
                                    }}
                                    className="text-xs px-3 py-2.5 rounded-xl bg-white/10 border border-white/10 hover:bg-white/15 text-neutral-100"
                                  >
                                    View profile
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => removeFriend(f.friend_id)}
                                    className="text-xs px-3 py-2.5 rounded-xl bg-red-500/[0.08] border border-red-500/15 hover:bg-red-500/15 text-neutral-400 hover:text-neutral-200"
                                    aria-label={`Remove ${display.primary}`}
                                    title="Remove friend"
                                  >
                                    Remove
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : friendsList.length ? (
                        <EmptyState
                          title="No friends match that search"
                          message="Try a different name or clear the search."
                        />
                      ) : (
                        <EmptyState
                          title="Your circle is empty"
                          message="Search for someone above and send your first friend request."
                        />
                      )}
                    </div>
                  ) : null}

                  {friendsTab === "requests" ? (
                    <div className="space-y-5">
                      <label className="block">
                        <div className="text-xs text-neutral-400 mb-1">
                          Search requests
                        </div>

                        <input
                          value={friendsQuery}
                          onChange={(e) => setFriendsQuery(e.target.value)}
                          placeholder="Search incoming or sent requests..."
                          className="w-full h-[44px] rounded-xl bg-neutral-950 border border-neutral-800 px-3 text-base sm:text-sm outline-none focus:border-neutral-500"
                        />
                      </label>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        <Panel
                          title="Incoming"
                          right={
                            <span className="text-xs text-neutral-500">
                              {filteredIncomingRequests.length}
                            </span>
                          }
                        >
                          <div className="space-y-3">
                            {filteredIncomingRequests.length ? (
                              filteredIncomingRequests.map((r) => {
                                const display = getFriendDisplay(
                                  r.requester_id,
                                  r.requester
                                );

                                return (
                                  <div
                                    key={r.id}
                                    className="rounded-2xl bg-neutral-950/70 border border-white/10 p-3"
                                  >
                                    <div className="flex items-center gap-3">
                                      <div className="h-11 w-11 rounded-xl stack-accent border border-white/10 grid place-items-center text-sm font-semibold text-neutral-100 shrink-0">
                                        {friendInitials(display.primary)}
                                      </div>

                                      <div className="min-w-0 flex-1">
                                        <div className="text-sm font-medium text-neutral-200 truncate">
                                          {display.primary}
                                        </div>

                                        <div className="text-[11px] text-neutral-600 truncate">
                                          {r.requester?.username
                                            ? `@${r.requester.username}`
                                            : display.secondary}
                                        </div>

                                        {r.created_at ? (
                                          <div className="text-[10px] text-neutral-600 mt-1">
                                            Sent {safeDateLabel(r.created_at)}
                                          </div>
                                        ) : null}
                                      </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2 mt-3">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          acceptFriendRequest(
                                            r.id,
                                            r.requester_id
                                          )
                                        }
                                        className="text-xs px-3 py-2.5 rounded-xl stack-good hover:opacity-95"
                                      >
                                        Accept
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() =>
                                          declineFriendRequest(r.id)
                                        }
                                        className="text-xs px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                                      >
                                        Decline
                                      </button>
                                    </div>
                                  </div>
                                );
                              })
                            ) : (
                              <div className="py-8 text-center">
                                <div className="text-sm text-neutral-300">
                                  No incoming requests
                                </div>
                                <div className="text-xs text-neutral-600 mt-1">
                                  New requests will appear here.
                                </div>
                              </div>
                            )}
                          </div>
                        </Panel>

                        <Panel
                          title="Sent"
                          right={
                            <span className="text-xs text-neutral-500">
                              {filteredOutgoingRequests.length}
                            </span>
                          }
                        >
                          <div className="space-y-3">
                            {filteredOutgoingRequests.length ? (
                              filteredOutgoingRequests.map((r) => {
                                const display = getFriendDisplay(
                                  r.requested_id,
                                  r.requested
                                );

                                return (
                                  <div
                                    key={r.id}
                                    className="rounded-2xl bg-neutral-950/70 border border-white/10 p-3"
                                  >
                                    <div className="flex items-center gap-3">
                                      <div className="h-11 w-11 rounded-xl stack-accent border border-white/10 grid place-items-center text-sm font-semibold text-neutral-100 shrink-0">
                                        {friendInitials(display.primary)}
                                      </div>

                                      <div className="min-w-0 flex-1">
                                        <div className="text-sm font-medium text-neutral-200 truncate">
                                          {display.primary}
                                        </div>

                                        <div className="text-[11px] text-neutral-600 truncate">
                                          {r.requested?.username
                                            ? `@${r.requested.username}`
                                            : display.secondary}
                                        </div>

                                        <div className="flex items-center gap-2 mt-1">
                                          <span className="inline-flex px-2 py-0.5 rounded-lg bg-amber-400/10 border border-amber-400/15 text-[10px] text-amber-100/70">
                                            Pending
                                          </span>

                                          {r.created_at ? (
                                            <span className="text-[10px] text-neutral-600">
                                              {safeDateLabel(r.created_at)}
                                            </span>
                                          ) : null}
                                        </div>
                                      </div>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        cancelOutgoingFriendRequest(r.id)
                                      }
                                      className="w-full mt-3 text-xs px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-neutral-300"
                                    >
                                      Cancel request
                                    </button>
                                  </div>
                                );
                              })
                            ) : (
                              <div className="py-8 text-center">
                                <div className="text-sm text-neutral-300">
                                  No sent requests
                                </div>
                                <div className="text-xs text-neutral-600 mt-1">
                                  Requests you send will appear here until accepted.
                                </div>
                              </div>
                            )}
                          </div>
                        </Panel>
                      </div>
                    </div>
                  ) : null}

                  {friendsTab === "activity" ? (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <MiniStat label="Visible updates" value={String(friendOnlyActivity.length)} sub="latest 40" />
                        <MiniStat label="Friends" value={String(friendsList.length)} sub="in your circle" />
                        <MiniStat label="Active now" value={String(Array.from(friendSummaryById.values()).filter((summary) => summary.active > 0).length)} sub="with media in progress" />
                      </div>

                      <Panel title="Friend activity" right={<span className="text-xs text-neutral-500">{friendActivityStatus}</span>}>
                        <div className="space-y-2">
                          {friendOnlyActivity.length ? (
                            friendOnlyActivity.map((entry) => (
                              <div key={entry.id} className="rounded-2xl bg-neutral-950/75 border border-white/10 p-3 sm:p-4">
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0 flex-1">
                                    <div className="text-sm text-neutral-200">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedFriendProfileId(entry.actorId);
                                          setFriendProfileView("all");
                                          setFriendProfileQuery("");
                                          setFriendProfileMobileTab("profile");
                                        }}
                                        className="font-semibold hover:text-white"
                                      >
                                        {entry.actorName}
                                      </button>{" "}
                                      <span className="text-neutral-400">
                                        {entry.status === "completed"
                                          ? "completed"
                                          : entry.status === "in_progress"
                                          ? "updated"
                                          : entry.status === "planned"
                                          ? "planned"
                                          : "dropped"}
                                      </span>{" "}
                                      <span className="font-medium">{entry.itemTitle}</span>
                                    </div>
                                    <div className="text-[11px] text-neutral-500 mt-1">
                                      {TYPE_LABEL[entry.itemType]} • {new Date(entry.date).toLocaleString()}{entry.favorite ? " • Favorite" : ""}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedFriendProfileId(entry.actorId);
                                      setFriendProfileView("all");
                                      setFriendProfileQuery("");
                                      setFriendProfileMobileTab("library");
                                    }}
                                    className="shrink-0 text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                                  >
                                    Library
                                  </button>
                                </div>
                              </div>
                            ))
                          ) : (
                            <EmptyState title="No visible friend activity yet" message="Public updates from your friends will appear here." />
                          )}
                        </div>
                      </Panel>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}

          {/* FEED PAGE */}
          {view === "feed" ? (
            <div className="space-y-4 max-w-5xl mx-auto">
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 text-center sm:text-left">
                <div>
                  <div className="text-lg font-semibold text-neutral-200">Activity Feed</div>
                  <div className="text-sm text-neutral-500">
                    Latest activity from you and any friends
                  </div>
                </div>

                <button
                  type="button"
                  onClick={loadFriendActivity}
                  className="text-xs px-3 py-2 rounded-xl bg-white/10 border border-white/10 hover:bg-white/15"
                >
                  Refresh feed
                </button>
              </div>

                <div className="ui-options" role="group" aria-label="Activity source">
                  {["Everyone","Friends","Me"].map(scope=><button type="button" key={scope} onClick={()=>setFeedScope(scope)} aria-pressed={scope===feedScope}>{scope}</button>)}
                </div>
              <Panel title="Latest activity" right={<span className="text-xs text-neutral-500">{friendActivityStatus}</span>}>
                <div className="space-y-2">
                  {activityFeed.length ? (
                    activityFeed.map((a) => (
                      <div key={a.id} className="ui-event rounded-2xl bg-neutral-950/80 border border-white/10 px-3 py-3 shadow-sm">
                        <span className="ui-initials" aria-hidden="true">{friendInitials(a.actorName)}</span>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm text-neutral-200 break-words">
                              <span className="font-medium">{a.actorName}</span>{" "}
                              {a.status === "completed"
                                ? "completed"
                                : a.status === "in_progress"
                                ? "started / updated"
                                : a.status === "planned"
                                ? "planned"
                                : "dropped"}{" "}
                              <span className="font-medium">{a.itemTitle}</span>
                            </div>
                            <div className="text-[11px] text-neutral-500 mt-1">
                              {TYPE_LABEL[a.itemType]} • {new Date(a.date).toLocaleString()}
                              {a.favorite ? " • Favorite" : ""}
                            </div>
                          </div>
                          <div className="text-xs text-neutral-500 capitalize">{a.status.replace("_", " ")}</div>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-sm text-neutral-500">No activity yet.</div>
                  )}
                </div>
              </Panel>
            </div>
          ) : null}

          {/* DISCOVER PAGE */}
          {(view==="discover" || warmUser===userId && !!userId) && <div hidden={view!=="discover"} className="catalog-page space-y-4 max-w-5xl mx-auto">
            <div className="ui-options flex flex-wrap">{["For you","Browse","Series","Releases"].map(n=>
              <button type="button" key={n} aria-pressed={section===n} onClick={()=>{if(n==="For you"&&section===n)rotate(v=>v+1);setSection(n)}}>{n}</button>)}</div>
            <div hidden={section!=="For you"}><Discovery key={userId+":picks"} items={items} mode="For you" add={addDiscoverItem} round={round}/></div>
            {["Browse","Series","Releases"].map(tab=>visited.includes(tab)||section===tab?<div key={userId+":"+tab} hidden={section!==tab}>
              {tab==="Series"?<CatalogShelf items={items} add={addDiscoverItem} upcoming={false}/>:<Discovery items={items} mode={tab} add={addDiscoverItem} round={round}/>}
            </div>:null)}
          </div>}

          {/* FEEDBACK PAGE */}
          {view === "feedback" ? (
            <div className="space-y-4 max-w-5xl mx-auto">
              <div className="text-center sm:text-left">
                <div className="text-lg font-semibold text-neutral-200">Suggestions / Problems</div>
                <div className="text-sm text-neutral-500">
                  Send feedback
                </div>
              </div>

              <Panel title="Submit feedback">
                <form onSubmit={submitFeedback} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,1fr)] gap-3">
                    <Select
                      label="Type"
                      value={feedbackType}
                      onChange={(v) => setFeedbackType(v as "suggestion" | "problem")}
                      options={[
                        { value: "suggestion", label: "Suggestion" },
                        { value: "problem", label: "Problem" },
                      ]}
                    />
                    <TextArea
                      label="What did you notice?"
                      value={feedbackText}
                      onChange={setFeedbackText}
                      placeholder="Write the idea, bug, or problem here..."
                    />
                  </div>

                  <button type="submit" className="px-4 py-2 rounded-xl stack-good hover:opacity-95">
                    Save feedback
                  </button>
                </form>
              </Panel>

              <Panel title="Saved feedback" right={<span className="text-xs text-neutral-500">{feedbackEntries.length}</span>}>
                <div className="space-y-2">
                  {feedbackEntries.length ? (
                    feedbackEntries.map((f) => (
                      <div key={f.id} className="rounded-2xl bg-neutral-950/80 border border-white/10 px-3 py-3 shadow-sm">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-xs text-neutral-500 mb-1">
                              {resolved.includes(userId+":"+f.id)?"Resolved · ":""}{f.type === "problem" ? "Problem" : "Suggestion"} • {new Date(f.createdAt).toLocaleString()}
                            </div>
                            <div className="text-sm text-neutral-200 whitespace-pre-wrap">{f.message}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setFeedbackEntries((prev) => prev.filter((x) => x.id !== f.id))}
                            className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-sm text-neutral-500">No feedback saved yet.</div>
                  )}
                </div>
              </Panel>

              {isAdminUser ? (
                <Panel
                  title="Admin feedback inbox"
                  right={
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-neutral-500">{adminFeedbackStatus}</span>
                      <button
                        type="button"
                        onClick={loadAdminFeedback}
                        className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                      >
                        Refresh
                      </button>
                    </div>
                  }
                >
                  <div className="text-xs text-neutral-500 mb-3">
                    Mark a report resolved to notify its author in Stack.
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,220px)_auto] gap-3 items-end mb-4">
                    <Select
                      label="Admin filter"
                      value={adminFeedbackFilter}
                      onChange={(v) => setAdminFeedbackFilter(v as typeof adminFeedbackFilter)}
                      options={[
                        { value: "all", label: "All feedback" },
                        { value: "suggestion", label: "Suggestions only" },
                        { value: "problem", label: "Problems only" },
                        { value: "new", label: "New" },
                        { value: "reviewed", label: "Reviewed" },
                        { value: "done", label: "Done" },
                      ]}
                    />
                    <Toggle label="Hide done" checked={adminHideDone} onChange={setAdminHideDone} />
                  </div>

                  <div className="space-y-2">
                    {filteredAdminFeedbackRows.length ? (
                      filteredAdminFeedbackRows.map((f) => (
                        <div key={`${f.userId}:${f.id}`} className="rounded-2xl bg-neutral-950/80 border border-white/10 px-3 py-3 shadow-sm">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="text-xs text-neutral-500 mb-1">
                                {f.type === "problem" ? "Problem" : "Suggestion"} • {(f.status ?? "new").toUpperCase()} • {new Date(f.createdAt).toLocaleString()}
                              </div>
                              <div className="text-[11px] text-neutral-600 mb-2 truncate">
                                From: {f.userLabel} • {f.userId}
                              </div>
                              <div className="text-sm text-neutral-200 whitespace-pre-wrap">{f.message}</div>
                            </div>
                            <div className="shrink-0 text-[11px] px-2.5 py-1.5 rounded-lg border border-white/10 bg-white/[0.04] text-neutral-500">
                              {f.status==="done"?"Resolved":<button className="text-emerald-300 p-2" onClick={()=>resolveIssue(f)}>Resolve</button>}
                            </div>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="text-sm text-neutral-500">No submitted feedback matches this filter yet.</div>
                    )}
                  </div>
                </Panel>
              ) : null}
            </div>
          ) : null}

          {/* SETTINGS PAGE */}
          {view === "settings" ? (
            <div className="space-y-5 max-w-6xl mx-auto">
              <h2 className="text-2xl font-semibold">Settings</h2>

              <div className="stack-installed-refresh rounded-2xl stack-surface border border-white/10 p-3">
                <button
                  type="button"
                  className="w-full min-h-11 rounded-xl bg-white/5 border border-white/10 px-4 py-2 text-sm"
                  onClick={() => {
                    if (!userId || !cloudLoaded || loadedUserId !== userId ||
                        activeAuthUserRef.current !== userId || confirmedUserIdRef.current !== userId ||
                        savePendingCountRef.current > 0 || cloudDirtyRef.current ||
                        persistenceFingerprint(items, settings, feedbackEntries) !== lastPersistedFingerprintRef.current) {
                      window.alert("Wait for Stack to finish saving before refreshing. If cloud sync failed, export your edits first.");
                      return;
                    }
                    if (!window.confirm("Refresh Stack to load the latest version? Finish any open form drafts first.")) return;
                    const url = new URL(window.location.href);
                    url.searchParams.set("_stack_refresh", String(Date.now()));
                    window.location.replace(url.toString());
                  }}
                >
                  Refresh installed app
                </button>
              </div>

              {settingsTab==="menu" ? <div className="pref-menu stack-surface">
                {([
                  ["profile","Profile & account","Name, bio, banner and sign-in"],
                  ["appearance","Appearance","Theme, posters, layout and spacing"],
                  ["behavior","Library defaults","Start page, ratings and tracking"],
                  ["motion","Sound & motion","Effects and touch feedback"],
                  ["privacy","Privacy & friends","Shared information and preview"],
                  ["import","Data & backups","Import, export and restore"],
                  ["admin","Owner","Member management"]
                ] as const).map(([id,label,detail])=>id==="admin"&&!isAdminUser?null:
                  <button key={id} onClick={()=>setSettingsTab(id)}><span>{label}<small>{detail}</small></span><span aria-hidden>›</span></button>)}
              </div>:<button className="min-h-11 text-sm" onClick={()=>setSettingsTab("menu")}>‹ All settings</button>}
              {settingsTab === "profile" ? (
                <div className="space-y-4">
                  <Panel title="Profile / personal info">
                    <div className="mb-4 rounded-2xl border border-emerald-400/15 bg-emerald-400/[0.05] px-4 py-3">
                      <div className="text-[10px] uppercase tracking-[0.16em] text-emerald-300/70">Verified Stack session</div>
                      <div className="text-sm text-neutral-200 mt-1 break-all">{authEmail || "Authenticated user"}</div>
                      {userId ? <div className="text-[10px] text-neutral-600 mt-1 break-all">User ID: {userId}</div> : null}
                      <div className="text-[11px] text-neutral-500 mt-2">If this is not your account, log out immediately</div>
                    </div>
                    {userId && authEmail && <details className="mb-4 rounded-2xl border border-white/15 p-4">
                      <summary className="cursor-pointer text-sm font-semibold py-2">Email sign-in</summary>
                      <SetStackPassword key={userId} userId={userId} email={authEmail} />
                    </details>}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Text
                        label="Display name"
                        value={settings.displayName ?? ""}
                        onChange={(v) => updateSettings({ displayName: v })}
                        helper="Used across your Stack profile and activity feed"
                      />
                      <Text
                        label="Custom ID tag"
                        value={settings.usernameTag ?? ""}
                        onChange={(v) => updateSettings({ usernameTag: v })}
                        helper="A display tag."
                      />
                    </div>

                    <div className="mt-3">
                      <TextArea
                        label="Profile bio"
                        value={settings.profileBio ?? ""}
                        onChange={(v) => updateSettings({ profileBio: v })}
                        placeholder="What are you watching, reading, playing, or collecting?"
                      />
                    </div>
                  </Panel>

                  <Panel title="Profile banner">
                    <Text
                      label="Banner image URL"
                      value={settings.bannerImageUrl ?? ""}
                      onChange={(v) => updateSettings({ bannerImageUrl: v })}
                      helper="Used as a decorative banner in Settings and future profile surfaces."
                    />
                    <div className="mt-4 overflow-hidden rounded-3xl border border-white/10 min-h-[170px] relative bg-[#03060e]">
                      <div
                        className="absolute inset-0 bg-cover bg-center"
                        style={{
                          backgroundColor: "var(--stack-custom-banner-base, #03060e)",
                          backgroundImage: bannerImageUrl
                            ? `url(${JSON.stringify(bannerImageUrl)})`
                            : "var(--stack-custom-banner-image, none)",
                        }}
                      />
                      <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/35 to-transparent" />
                      <div className="relative p-5 sm:p-7 flex items-end min-h-[170px]">
                        <div>
                          <div className="stack-section-kicker">Stack profile</div>
                          <div className="text-2xl font-semibold text-white mt-1">
                            {settings.displayName?.trim() || settings.usernameTag?.trim() || "Your profile"}
                          </div>
                          <div className="text-sm text-neutral-300 mt-1 max-w-xl line-clamp-2">
                            {settings.profileBio?.trim() || "Your bio preview will appear here."}
                          </div>
                        </div>
                      </div>
                    </div>
                  </Panel>
                </div>
              ) : null}

              {settingsTab === "appearance" ? (
                <div className="space-y-4">
                  <Panel title="Appearance" right={<span className="text-xs text-neutral-500">Layout, color, density, and shape</span>}>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <div className="rounded-2xl bg-neutral-950/72 border border-white/10 p-4">
                        <Select
                          label="Color theme"
                          value={settings.colorTheme ?? DEFAULT_SETTINGS.colorTheme}
                          onChange={(v) => updateSettings({ colorTheme: v as StackColorTheme })}
                          options={STACK_COLOR_THEME_OPTIONS.map((t) => ({ value: t.value, label: t.label }))}
                        />
                        <div className="mt-3 grid grid-cols-6 gap-1.5">
                          {STACK_COLOR_THEME_OPTIONS.map((t) => {
                            const theme = STACK_COLOR_THEMES[t.value];
                            return (
                              <button
                                key={t.value}
                                type="button"
                                onClick={() => updateSettings({ colorTheme: t.value })}
                                className={[
                                  "h-9 rounded-xl border transition",
                                  (settings.colorTheme ?? DEFAULT_SETTINGS.colorTheme) === t.value
                                    ? "border-white/50 ring-2 ring-white/20"
                                    : "border-white/10 hover:border-white/25",
                                ].join(" ")}
                                style={{ background: theme.accent }}
                                title={t.label}
                              />
                            );
                          })}
                        </div>
                        <div className="text-[11px] text-neutral-500 mt-3">
                          {STACK_COLOR_THEME_OPTIONS.find((t) => t.value === (settings.colorTheme ?? DEFAULT_SETTINGS.colorTheme))?.description}
                        </div>
                      </div>

                      <div className="rounded-2xl bg-neutral-950/72 border border-white/10 p-4 space-y-3">
                        <Select
                          label="Library layout"
                          value={libraryStyle}
                          onChange={(v) => {preferPoster(false);try{localStorage.setItem("style-chosen:"+userId,"yes")}catch{}setBoardView(false);updateSettings({ libraryStyle: v as StackLibraryStyle })}}
                          options={[
                            { value: "detailed", label: "Detailed list" },
                            { value: "poster", label: "Poster grid" },
                          ]}
                        />
                        <Select
                          label="Poster size"
                          value={settings.posterSize ?? DEFAULT_SETTINGS.posterSize}
                          onChange={(v) => updateSettings({ posterSize: v as StackPosterSize })}
                          options={[
                            { value: "small", label: "Small" },
                            { value: "medium", label: "Medium" },
                            { value: "large", label: "Large" },
                          ]}
                        />
                      </div>

                      <div className="rounded-2xl bg-neutral-950/72 border border-white/10 p-4 space-y-3">
                        <Select
                          label="Corner style"
                          value={settings.cornerStyle ?? DEFAULT_SETTINGS.cornerStyle}
                          onChange={(v) => updateSettings({ cornerStyle: v as StackCornerStyle })}
                          options={[
                            { value: "rounded", label: "Rounded" },
                            { value: "square", label: "Square" },
                          ]}
                        />
                        <div className="text-[11px] text-neutral-500">
                        </div>
                      </div>

                      <div className="rounded-2xl bg-neutral-950/72 border border-white/10 p-4 space-y-3">
                        <Toggle label="Compact spacing" checked={!!settings.compactMode} onChange={(v) => updateSettings({ compactMode: v })} />
                        <div className="text-[11px] text-neutral-500">
                          Compact mode reduces padding while keeping the same information and controls.
                        </div>
                      </div>
                    </div>
                  </Panel>

                  <Panel title="Custom background">
                    <Text
                      label="Background image URL"
                      value={settings.backgroundImageUrl ?? ""}
                      onChange={(v) => updateSettings({ backgroundImageUrl: v })}
                      helper="A dark readability layer is always placed over the image so text remains usable."
                    />
                    {backgroundImageUrl ? (
                      <div
                        className="mt-4 min-h-[180px] rounded-3xl border border-white/10 bg-cover bg-center relative overflow-hidden"
                        style={{ backgroundImage: `url(${JSON.stringify(backgroundImageUrl)})` }}
                      >
                        <div className="absolute inset-0 bg-black/55" />
                        <div className="relative p-5 text-sm text-neutral-100">Background preview</div>
                      </div>
                    ) : null}
                  </Panel>

                  <Panel title="List information">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                      <Toggle label="Rating" checked={settings.showListRating !== false} onChange={(v) => updateSettings({ showListRating: v })} />
                      <Toggle label="Type" checked={settings.showListType !== false} onChange={(v) => updateSettings({ showListType: v })} />
                      <Toggle label="Progress" checked={settings.showListProgress !== false} onChange={(v) => updateSettings({ showListProgress: v })} />
                      <Toggle label="Notes" checked={settings.showListNotes !== false} onChange={(v) => updateSettings({ showListNotes: v })} />
                      <Toggle label="Tags" checked={settings.showListTags !== false} onChange={(v) => updateSettings({ showListTags: v })} />
                    </div>
                    <div className="text-[11px] text-neutral-500 mt-3">
                      These are display preferences only
                    </div>
                  </Panel>
                </div>
              ) : null}

              {settingsTab === "privacy" ? (
                <div className="space-y-4">
                  <Panel title="Friend profile privacy">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <Toggle
                        label="Show bio to friends"
                        checked={settings.showProfileBioToFriends !== false}
                        onChange={(v) => updateSettings({ showProfileBioToFriends: v })}
                      />
                      <Toggle
                        label="Show ratings to friends"
                        checked={settings.showRatingsToFriends !== false}
                        onChange={(v) => updateSettings({ showRatingsToFriends: v })}
                      />
                      <Toggle
                        label="Show notes to friends"
                        checked={settings.showNotesToFriends !== false}
                        onChange={(v) => updateSettings({ showNotesToFriends: v })}
                      />
                      <Toggle
                        label="Show tags to friends"
                        checked={settings.showTagsToFriends !== false}
                        onChange={(v) => updateSettings({ showTagsToFriends: v })}
                      />
                    </div>
                    <div className="text-[11px] text-neutral-500 mt-3">
                      Private items are always hidden from friends. These controls decide what details friends see on public items.
                    </div>
                  </Panel>

                  <Panel
                    title="Preview what friends can see"
                    right={
                      <button
                        type="button"
                        onClick={() => setOwnFriendPreviewOpen((prev) => !prev)}
                        className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                      >
                        {ownFriendPreviewOpen ? "Hide preview" : "Show preview"}
                      </button>
                    }
                  >
                    <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
                      <MiniStat label="Visible" value={String(ownFriendPreviewStats.total)} sub="items" />
                      <MiniStat label="Completed" value={String(ownFriendPreviewStats.completed)} sub="finished" />
                      <MiniStat label="In progress" value={String(ownFriendPreviewStats.inProgress)} sub="active" />
                      <MiniStat
                        label="Average"
                        value={settings.showRatingsToFriends === false ? "Hidden" : formatRatingValue(ownFriendPreviewStats.avgRating, settings.ratingFormat)}
                        sub="rating"
                      />
                      <MiniStat
                        label="Top genre"
                        value={settings.showTagsToFriends === false ? "Hidden" : ownFriendPreviewStats.topGenre}
                        sub={settings.showTagsToFriends === false ? "tags" : `${ownFriendPreviewStats.topGenreCount}`}
                      />
                    </div>

                    {ownFriendPreviewOpen ? (
                      <div className="mt-4 space-y-3">
                        <div className="rounded-2xl bg-neutral-950/70 border border-white/10 px-3 py-3 text-sm text-neutral-300 whitespace-pre-wrap">
                          {settings.showProfileBioToFriends === false
                            ? "Profile description hidden."
                            : settings.profileBio?.trim() || "No profile description yet."}
                        </div>

                        {ownFriendPreviewItems.length ? (
                          ownFriendPreviewItems.slice(0, 5).map((item) => (
                            <FriendReadOnlyRow
                              key={`preview:${item.id}`}
                              item={item}
                              ratingFormat={settings.ratingFormat ?? "ten"}
                              privacy={profilePrivacyFromSettings(settings)}
                            />
                          ))
                        ) : (
                          <div className="text-sm text-neutral-500">
                            Friends would not see any items yet because your items are private or your Stack is empty.
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-xs text-neutral-500 mt-3">Friends view</div>
                    )}
                  </Panel>
                </div>
              ) : null}

              {settingsTab === "behavior" ? (
                <Panel title="Site preferences">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                    <div className="rounded-2xl bg-neutral-950/72 border border-white/10 p-4 min-h-[152px]">
                      <Select
                        label="Rating display"
                        value={settings.ratingFormat ?? "ten"}
                        onChange={(v) => updateSettings({ ratingFormat: v as RatingFormat })}
                        options={[
                          { value: "ten", label: "10-point scale" },
                          { value: "five", label: "5-point scale" },
                          { value: "stars", label: "Stars" },
                          { value: "percent", label: "Percent" },
                        ]}
                      />
                      <div className="text-[11px] text-neutral-500 mt-3">
                        Ratings are saved as 0–10 internally. Current display: {ratingFormatLabel(settings.ratingFormat)}.
                      </div>
                    </div>

                  </div>
                </Panel>
              ) : null}
              {settingsTab==="motion" ? (
                <Panel title="Sound & motion">
                  <div className="space-y-3">
                    <Toggle label="Reduce motion on this device" checked={reduced} onChange={v=>devicePref("motion",v)} />
                    <Toggle label="Haptics on supported devices" checked={haptic} onChange={v=>devicePref("haptic",v)} />
                    <div className="rounded-2xl bg-neutral-950/72 border border-white/10 p-4 min-h-[152px] space-y-3">
                      <Select
                        label="Default add status"
                        value={settings.defaultAddStatus ?? DEFAULT_SETTINGS.defaultAddStatus}
                        onChange={(v) => {
                          const nextStatus = v as Status;
                          updateSettings({ defaultAddStatus: nextStatus });
                          if (!String(form.title || "").trim()) setForm((prev) => ({ ...prev, status: nextStatus }));
                        }}
                        options={[
                          { value: "completed", label: "Completed" },
                          { value: "in_progress", label: "In Progress" },
                          { value: "planned", label: "Planned" },
                          { value: "dropped", label: "Dropped" },
                        ]}
                      />
                      <div className="text-[11px] text-neutral-500">New items start with this status unless you change it.</div>
                    </div>

                    <div className="rounded-2xl bg-neutral-950/72 border border-white/10 p-4 min-h-[152px] space-y-3">
                      <Select label="Starting page" value={settings.startPage||"/"} onChange={v=>updateSettings({startPage:v})}
                      options={Object.entries(routes).map(([value,key])=>({value,label:key==="all"?"Library":key.charAt(0).toUpperCase()+key.slice(1).replace("_"," ")}))}/>
                      <Select
                        label="Default All page view"
                        value={settings.defaultBoardView ?? DEFAULT_SETTINGS.defaultBoardView}
                        onChange={(v) => {
                          const nextView = v as "board" | "list";
                          updateSettings({ defaultBoardView: nextView });
                          setBoardView(nextView === "board");
                        }}
                        options={[
                          { value: "board", label: "Board view" },
                          { value: "list", label: "Library view" },
                        ]}
                      />
                    </div>

                    <div className="rounded-2xl bg-neutral-950/72 border border-white/10 p-4 min-h-[152px] space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
                        <div>
                          <div className="text-xs text-neutral-400 mb-1">Sound effects</div>
                          <Toggle
                            label="Hover/click sounds"
                            checked={!!settings.soundEffects}
                            onChange={(v) => updateSettings({ soundEffects: v })}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => playStackSoundEffect("click", settings.soundVolume ?? 1)}
                          className="h-[42px] px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-sm"
                        >
                          Test sound
                        </button>
                      </div>

                      <label className="block">
                        <div className="flex items-center justify-between gap-3 text-xs text-neutral-400 mb-1">
                          <span>Sound volume</span>
                          <span className="text-neutral-500">{Math.round((settings.soundVolume ?? 1) * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min="0.25"
                          max="3"
                          step="0.05"
                          value={settings.soundVolume ?? 1}
                          onChange={(e) => updateSettings({ soundVolume: Number(e.target.value) })}
                          className="w-full accent-emerald-500"
                        />
                      </label>
                    </div>
                  </div>
                </Panel>
              ) : null}

              {settingsTab === "import" ? (
                <LibraryImportPanel
                  pasteText={importPasteText}
                  defaultYear={importDefaultYear}
                  candidates={importCandidates}
                  duplicateIds={importDuplicateIds}
                  status={importStatus}
                  matching={importMatching}
                  malArtworkRepairing={malArtworkRepairing}
                  repairableMalArtworkCount={repairableMalArtworkCount}
                  secureReady={!!userId && cloudLoaded && loadedUserId === userId && confirmedUserIdRef.current === userId}
                  onPasteTextChange={setImportPasteText}
                  onDefaultYearChange={setImportDefaultYear}
                  onParsePaste={parseSmartImportText}
                  onMalFiles={handleMalImportFiles}
                  onRepairMalArtwork={repairMissingMalArtwork}
                  onLetterboxdFiles={handleLetterboxdImportFiles}
                  onUpdateCandidate={updateImportCandidate}
                  onMatchMetadata={matchImportMetadata}
                  onImportSelected={commitImportCandidates}
                  pendingBackup={pendingStackBackup}
                  onExportBackup={exportStackBackup}
                  onBackupFile={handleStackBackupFile}
                  onRestoreBackup={restorePendingStackBackup}
                  onClearBackup={() => setPendingStackBackup(null)}
                  onClear={() => {
                    setImportCandidates([]);
                    setImportStatus("");
                  }}
                />
              ) : null}

              {settingsTab === "admin" && isAdminUser ? (
                <OwnerAdminDashboard
                  overview={adminOverview}
                  status={adminOverviewStatus}
                  members={adminMembers}
                  selectedMember={selectedAdminMember}
                  onSelectMember={setSelectedAdminMemberId}
                  onRefresh={loadAdminOverview}
                  ratingFormat={settings.ratingFormat ?? "ten"}
                />
              ) : null}
            </div>
          ) : null}

          {/* LIST PAGES */}
          {view !== "stats" && view !== "add" && view !== "friends" && view !== "feed" && view !== "discover" && view !== "feedback" && view !== "settings" ? (
            <div className={view === "all" && boardView ? "space-y-4" : "space-y-4 max-w-5xl mx-auto"}>
              <div className="ui-filter stack-surface rounded-3xl border border-white/10 p-3 sm:p-4 space-y-3">
                  <div className="ui-library-title"><h2>{navMain.find(n=>n.key===view && view!=="all")?.label??"Library"}</h2><span aria-live="polite">{filtered.length} {filtered.length===1?"title":"titles"}</span></div>
                <div className="library-tools">
                  <input type="search" aria-label="Search library" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search titles, notes, tags" />
                  <button type="button" onClick={()=>setMobileFiltersOpen(true)} aria-haspopup="dialog">
                    Filters{activeFilters ? " · "+activeFilters : ""}
                  </button>
                  <select aria-label="Library layout" value={view==="all"&&boardView?"board":libraryStyle}
                    onChange={e=>{
                      const style=e.target.value;
                      setBoardView(style==="board");
                      if(style!=="board"){
                        preferPoster(false);
                        try{localStorage.setItem("style-chosen:"+userId,"yes")}catch{}
                        updateSettings({libraryStyle:style as StackLibraryStyle});
                      }
                    }}>
                    <option value="poster">Posters</option>
                    <option value="detailed">List</option>{view==="all"&&<option value="board">Board</option>}
                  </select>
                </div>
                {(activeFilters>0||query)&&<button className="text-sm justify-self-start min-h-11" onClick={clearStackFilters}>Clear filters</button>}
              </div>

              {filtered.length === 0 ? (
                <EmptyState
                  title="No items match this view"
                  message="Try clearing search, format, tag, or favorite filters, or add something new to your Stack."
                />
              ) : null}

              {displayPreferencesReady ? (
              <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
                {view === "all" && boardView ? (
                  <BoardView
                    items={filtered}
                    onDelete={removeItem}
                    onUpdate={updateItem}
                    friendsById={friendsNameById}
                    ratingFormat={settings.ratingFormat ?? "ten"}
                  />
                ) : libraryStyle === "poster" ? (
                  <MediaPosterGrid
                    items={filtered}
                    onDelete={removeItem}
                    onUpdate={updateItem}
                    friendsById={friendsNameById}
                    ratingFormat={settings.ratingFormat ?? "ten"}
                    displayPrefs={listDisplayPrefs}
                  />
                ) : groupMode !== "none" && grouped ? (
                  <div className="space-y-6">
                    {grouped.map(([k, list]) => (
                      <section key={k} className="space-y-2">
                        <h3 className="text-sm text-neutral-400">{k}</h3>
                        <div className="space-y-3">
                          {list.map((i) => (
                            <MALRow
                              key={i.id}
                              item={i}
                              onDelete={() => removeItem(i.id)}
                              onUpdate={(patch) => updateItem(i.id, patch)}
                              friendsById={friendsNameById}
                              ratingFormat={settings.ratingFormat ?? "ten"}
                              displayPrefs={listDisplayPrefs}
                            />
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-6">
                    {STATUSES.map((s) => {
                      const list = byStatusFiltered[s.id];
                      if (!list.length) return null;

                      const collapsed = collapsedStatuses.has(s.id);

                      return (
                        <section key={s.id} className="space-y-3">
                          <button
                            type="button"
                            onClick={() => toggleCollapsedStatus(s.id)}
                            className="w-full flex items-center justify-between rounded-xl bg-neutral-900/40 ring-1 ring-neutral-800/70 px-3 py-2 text-left touch-manipulation"
                            aria-expanded={!collapsed}
                          >
                            <h3 className="text-sm text-neutral-300">{s.label}</h3>
                            <div className="text-xs text-neutral-500">
                              {collapsed ? "Show" : "Hide"} • {list.length}
                            </div>
                          </button>

                          {!collapsed ? (
                            <div className="space-y-3">
                              <div className="hidden sm:grid grid-cols-[72px_minmax(0,1fr)_minmax(72px,12%)_minmax(72px,12%)_minmax(140px,20%)] gap-3 px-3 py-2 rounded-xl bg-neutral-900/40 ring-1 ring-neutral-800/70 text-xs text-neutral-300">
                                <div />
                                <div>Title</div>
                                <div className="text-center">{listDisplayPrefs.showRating ? "Score" : "—"}</div>
                                <div className="text-center">{listDisplayPrefs.showType ? "Type" : "—"}</div>
                                <div className="text-center">{listDisplayPrefs.showProgress ? "Progress / Hours" : "—"}</div>
                              </div>

                              {list.map((i) => (
                                <MALRow
                                  key={i.id}
                                  item={i}
                                  onDelete={() => removeItem(i.id)}
                                  onUpdate={(patch) => updateItem(i.id, patch)}
                                  friendsById={friendsNameById}
                                  ratingFormat={settings.ratingFormat ?? "ten"}
                                />
                              ))}
                            </div>
                          ) : null}
                        </section>
                      );
                    })}
                  </div>
                )}
              </DndContext>
              ) : (
                <LibraryLoadingSkeleton />
              )}
            </div>
          ) : null}

          <footer className="pt-3 text-xs text-neutral-400" style={{color:/^(Saved|Loaded)$/.test(saveStatus)?"#6ee7b7":undefined}} aria-label="Save status">{saveStatus==="Saved"?"✓ Saved":saveStatus}</footer>
        </div>

        {view !== "stats" && view !== "add" && view !== "friends" && view !== "feed" && view !== "discover" && view !== "feedback" && view !== "settings" && mobileFiltersOpen ? (
          <StackDialog label="Filters" onClose={() => setMobileFiltersOpen(false)} sheet>
            <div className="stack-dialog-panel w-full max-w-lg rounded-t-3xl stack-mobile-readable-surface border border-white/10 shadow-2xl">
              <div className="shrink-0 flex items-center justify-between gap-3 p-4 border-b border-white/10">
                <div>
                  <div className="text-base font-semibold text-neutral-100">Filters</div>
                  <div className="text-xs text-neutral-500">{filtered.length} matching titles</div>
                </div>
                <button type="button" onClick={() => setMobileFiltersOpen(false)} className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10">
                  Close
                </button>
              </div>

              <div className="stack-dialog-body space-y-3 p-4">{formatButtons}
<div className="flex flex-wrap gap-3 mt-3">{[{label:"Minimum rating",v:minScore,set:setMinScore},{label:"Maximum rating",v:maxScore,set:setMaxScore},{label:"Tracked year",v:yearFilter,set:setYearFilter}].map(f=><label key={f.label} className="text-xs">{f.label}<input className="block bg-neutral-900 rounded-lg px-3 py-2 mt-1 w-32" type="number" inputMode={f.label==="Tracked year"?"numeric":"decimal"} min={0} max={f.label==="Tracked year"?9999:10} step={f.label==="Tracked year"?1:0.1} value={f.v} onChange={e=>f.set(e.target.value)}/></label>)}</div>
                <Select
                  label="Sort"
                  value={sortMode}
                  onChange={(v) => setSortMode(v as SortMode)}
                  options={[
                    { value: "newest", label: "Newest first" },
                    { value: "oldest", label: "Oldest first" },
                    { value: "title", label: "Title (A–Z)" },
                    { value: "rating_high", label: "Rating (high → low)" },
                    { value: "rating_low", label: "Rating (low → high)" },
                    { value: "updated", label: "Last updated" },
                    { value: "favorites", label: "Favorites first" },
                  ]}
                />

                <Select label="Tag filter" value={tagFilter} onChange={setTagFilter} options={tagFilterOptions} />
                <Toggle label="Favorites only" checked={favoriteOnly} onChange={setFavoriteOnly} />

              </div>
                <div className="stack-dialog-actions grid grid-cols-2 gap-2 p-4 border-t border-white/10">
                  <button type="button" onClick={clearStackFilters} className="text-sm px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10">
                    Clear filters
                  </button>
                  <button type="button" onClick={() => setMobileFiltersOpen(false)} className="text-sm px-3 py-2 rounded-xl stack-good hover:opacity-95">
                    Apply · {filtered.length}
                  </button>
                </div>
            </div>
          </StackDialog>
        ) : null}

          <StackNavigation mobile main={navMain} actions={navActions} view={view} counts={libraryCounts}/>

        {editUndo && userId===editUndo.user && cloudLoaded && loadedUserId===userId && !undoState &&
         items.includes(editUndo.after)&&
          <button className="fixed z-50 bottom-24 left-1/2 -translate-x-1/2 bg-neutral-950 border border-white/20 rounded-2xl px-5 py-3" onClick={()=>{
            setItems(prev=>prev.map(i=>i===editUndo.after?editUndo.before:i));
            setEditUndo(null);notify("");
          }}>Undo edit</button>}
        {undoState ? (
          <div className="fixed bottom-24 sm:bottom-4 left-1/2 -translate-x-1/2 z-50">
            <div className="flex items-center gap-3 rounded-2xl bg-neutral-950 border border-neutral-800 shadow-2xl px-4 py-3">
              <div className="text-sm text-neutral-200">
                Deleted <span className="font-semibold">{undoState.item.title}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setItems((prev) => {
                    const next = prev.slice();
                    next.splice(undoState.index, 0, undoState.item);
                    return next;
                  });
                  setUndoState(null);
                  if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
                  undoTimerRef.current = null;
                }}
                className="text-xs px-3 py-2 rounded-xl bg-white/10 border border-white/10 hover:bg-white/15"
              >
                Undo
              </button>
              <button
                type="button"
                onClick={() => {
                  setUndoState(null);
                  if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
                  undoTimerRef.current = null;
                }}
                className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}

/* ================= BOARD VIEW ================= */

export function BoardView({
  items,
  onDelete,
  onUpdate,
  friendsById,
  ratingFormat,
}: {
  items: MediaItem[];
  onDelete: (id: string) => void;
  onUpdate: (id: string, patch: ItemChange) => void;
  friendsById: Map<string, string>;
  ratingFormat: RatingFormat;
}) {
  const byStatus = useMemo(() => {
    const map: Record<Status, MediaItem[]> = { completed: [], in_progress: [], planned: [], dropped: [] };
    for (const i of items) map[i.status].push(i);
    return map;
  }, [items]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-3 items-start [&>section]:min-w-0 [&>section]:max-h-[70dvh] [&>section]:overflow-y-auto [overflow-wrap:anywhere]">
      {STATUSES.map((s) => (
        <StatusColumn key={s.id} status={s.id} title={s.label+" · "+byStatus[s.id].length}>
          <div className="space-y-3">
            {byStatus[s.id].map((i) => (
              <CardDraggable key={i.id} item={i} onDelete={() => onDelete(i.id)} onUpdate={(p) => onUpdate(i.id, p)} friendsById={friendsById} ratingFormat={ratingFormat} />
            ))}
            {!byStatus[s.id].length ? <div className="text-xs text-neutral-600 text-center py-8">Drop here</div> : null}
          </div>
        </StatusColumn>
      ))}
    </div>
  );
}

function StatusColumn({ status, title, children }: { status: Status; title: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });

  return (
    <section
      ref={setNodeRef}
      className={[
        "rounded-2xl ring-1 shadow-sm px-3 pb-3 min-h-[120px]",
        isOver ? "ring-emerald-500/40 bg-emerald-500/5" : "ring-neutral-800/80 bg-neutral-900/40",
      ].join(" ")}
    >
      <div className="sticky top-0 z-10 bg-neutral-900 border-b border-white/10 py-3 text-sm font-medium mb-3 text-neutral-200">{title}</div>
      {children}
    </section>
  );
}

export function MediaPosterGrid({
  items,
  onDelete,
  onUpdate,
  friendsById,
  ratingFormat,
  displayPrefs,
}: {
  items: MediaItem[];
  onDelete: (id: string) => void;
  onUpdate: (id: string, patch: ItemChange) => void;
  friendsById: Map<string, string>;
  ratingFormat: RatingFormat;
  displayPrefs: ListDisplayPreferences;
}) {
  return (
    <div className="stack-poster-grid">
      {items.map((item) => (
        <MediaPosterCard
          key={item.id}
          item={item}
          onDelete={() => onDelete(item.id)}
          onUpdate={(patch) => onUpdate(item.id, patch)}
          friendsById={friendsById}
          ratingFormat={ratingFormat}
          displayPrefs={displayPrefs}
        />
      ))}
    </div>
  );
}

function MediaPosterCard({
  item,
  onDelete,
  onUpdate,
  friendsById,
  ratingFormat,
  displayPrefs,
}: {
  item: MediaItem;
  onDelete: () => void;
  onUpdate: (patch: ItemChange) => void;
  friendsById: Map<string, string>;
  ratingFormat: RatingFormat;
  displayPrefs: ListDisplayPreferences;
}) {
  const [showDetail, setShowDetail] = React.useState(false);
  const [detailStartsEditing, setDetailStartsEditing] = React.useState(false);
  const poster = item.posterOverrideUrl || item.posterUrl;
  const withFriends = (item.withFriendIds ?? [])
    .map((id) => friendsById.get(id) ?? id)
    .filter(Boolean);

  return (
    <>
      {showDetail ? (
        <MediaItemDetailModal
          item={item}
          ratingFormat={ratingFormat}
          friendsById={friendsById}
          onUpdate={onUpdate}
          onDelete={onDelete}
          initialEditing={detailStartsEditing}
          onClose={() => {
            setShowDetail(false);
            setDetailStartsEditing(false);
          }}
        />
      ) : null}

      <article className="stack-poster-card rounded-3xl group">
        <button
          type="button"
          onClick={() => {
            setDetailStartsEditing(false);
            setShowDetail(true);
          }}
          className="block w-full aspect-[2/3] bg-neutral-950 overflow-hidden relative"
        >
          {poster ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              loading="lazy" decoding="async"
              src={poster}
              alt={item.title}
              className="w-full h-full object-cover transition duration-300 group-hover:scale-[1.025]"
            />
          ) : (
            <div className="w-full h-full grid place-items-center text-xs text-neutral-600">No cover</div>
          )}

          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/85 to-transparent" />
          <div className="absolute left-2 right-2 bottom-2 flex items-end justify-between gap-2">
            <span className="px-2 py-1 rounded-lg bg-black/55 border border-white/10 text-[10px] text-neutral-200 capitalize backdrop-blur-sm">
              {item.status.replace("_", " ")}
            </span>
            {item.favorite ? (
              <span className="px-2 py-1 rounded-lg bg-amber-400/15 border border-amber-300/20 text-[10px] text-amber-50">★</span>
            ) : null}
          </div>
        </button>

        <div className="p-3 space-y-2">
          <button
            type="button"
            onClick={() => {
              setDetailStartsEditing(false);
              setShowDetail(true);
            }}
            className="w-full text-left text-sm font-semibold text-neutral-100 line-clamp-2 min-h-[2.5rem] hover:text-white"
          >
            {item.title}
          </button>

          <div className="flex flex-wrap gap-1.5 text-[10px] text-neutral-500">
            {displayPrefs.showType ? (
              <span className="px-2 py-1 rounded-lg bg-white/5 border border-white/10">{TYPE_LABEL[item.type]}</span>
            ) : null}
            {displayPrefs.showRating ? (
              <span className="px-2 py-1 rounded-lg bg-white/5 border border-white/10">{formatRatingValue(item.rating, ratingFormat)}</span>
            ) : null}
            {item.isPrivate ? (
              <span className="px-2 py-1 rounded-lg bg-sky-400/10 border border-sky-400/20">Private</span>
            ) : null}
          </div>

          {displayPrefs.showProgress ? (
            <div className="text-[11px] text-neutral-500">
              {item.type === "game" ? "Hours" : "Progress"}: {readOnlyProgressLabel(item)}
            </div>
          ) : null}

          {displayPrefs.showTags && item.tags?.length ? (
            <div className="text-[11px] text-neutral-500 line-clamp-1">{displayTags(item.tags).join(" • ")}</div>
          ) : null}

          {displayPrefs.showNotes && item.notes ? (
            <div className="text-[11px] text-neutral-400 line-clamp-2">{item.notes}</div>
          ) : null}

          {withFriends.length ? (
            <div className="text-[10px] text-neutral-600 line-clamp-1">With: {withFriends.join(" • ")}</div>
          ) : null}

          <select
            value={item.status}
            onChange={(e) => onUpdate({ status: e.target.value as Status })}
            className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-2 py-2 text-xs outline-none focus:border-neutral-500"
          >
            <option value="completed">Completed</option>
            <option value="in_progress">In Progress</option>
            <option value="planned">Planned</option>
            <option value="dropped">Dropped</option>
          </select>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onUpdate({ favorite: !item.favorite })}
              className="text-[11px] px-2 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
              title={item.favorite ? "Remove favorite" : "Favorite"}
              aria-label={item.favorite ? "Remove favorite" : "Favorite"}
            >
              {item.favorite ? "★" : "☆"}
            </button>
            <button
              type="button"
              onClick={() => onUpdate({ isPrivate: !item.isPrivate })}
              className="text-[11px] px-2 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
              title={item.isPrivate ? "Make public" : "Make private"}
            >
              {item.isPrivate ? "Private" : "Public"}
            </button>
            <button
              type="button"
              onClick={() => {
                setDetailStartsEditing(true);
                setShowDetail(true);
              }}
              className="text-[11px] px-2 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
              title="Edit entry"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="text-[11px] px-2 py-2 rounded-xl bg-red-500/10 border border-red-500/20 hover:bg-red-500/20"
            >
              Delete
            </button>
          </div>
        </div>
      </article>
    </>
  );
}

/* ================= MAL ROW ================= */

export function MALRow({
  item,
  onDelete,
  onUpdate,
  friendsById,
  ratingFormat = "ten",
  displayPrefs = DEFAULT_LIST_DISPLAY,
}: {
  item: MediaItem;
  onDelete: () => void;
  onUpdate: (patch: ItemChange) => void;
  friendsById?: Map<string, string>;
  ratingFormat?: RatingFormat;
  displayPrefs?: ListDisplayPreferences;
}) {
  const displayPoster = item.posterOverrideUrl || item.posterUrl;
  const withFriends = (item.withFriendIds ?? [])
    .map((id) => friendsById?.get(id) ?? id)
    .filter(Boolean);

  const [isEditing, setIsEditing] = React.useState(false);
  const [draftTitle, setDraftTitle] = React.useState(item.title);
  const [draftDate, setDraftDate] = React.useState(finishDateInputValue(item.dateFinished));
  const [draftRating, setDraftRating] = React.useState(typeof item.rating === "number" ? String(item.rating) : "");
  const [draftNotes, setDraftNotes] = React.useState(item.notes ?? "");
  const [draftPosterOverride, setDraftPosterOverride] = React.useState(item.posterOverrideUrl ?? "");

  const [showFullNote, setShowFullNote] = React.useState(false);
  const [showDetail, setShowDetail] = React.useState(false);

  useEffect(() => {
    if (isEditing) return;
    setDraftTitle(item.title);
    setDraftDate(finishDateInputValue(item.dateFinished));
    setDraftRating(typeof item.rating === "number" ? String(item.rating) : "");
    setDraftNotes(item.notes ?? "");
    setDraftPosterOverride(item.posterOverrideUrl ?? "");
  }, [item.id, item.title, item.dateFinished, item.rating, item.notes, item.posterOverrideUrl, isEditing]);

  const cancelEdit = () => {
    setIsEditing(false);
    setDraftTitle(item.title);
    setDraftDate(finishDateInputValue(item.dateFinished));
    setDraftRating(typeof item.rating === "number" ? String(item.rating) : "");
    setDraftNotes(item.notes ?? "");
    setDraftPosterOverride(item.posterOverrideUrl ?? "");
  };

  const saveEdit = () => {
    if(item.releaseDate&&draftDate&&draftDate!==item.dateFinished&&draftDate<item.releaseDate){
      window.alert("Choose a date on or after "+item.releaseDate);return;
    }
    const nextTitle = String(draftTitle || "").trim();
    const nextDate = String(draftDate || "").trim();

    const ratingRaw = String(draftRating || "").trim();
    const ratingNum = ratingRaw === "" ? undefined : Number(ratingRaw);
    const nextRating =
      typeof ratingNum === "number" && Number.isFinite(ratingNum) ? clamp(ratingNum, 0, 10) : undefined;

    const notesRaw = String(draftNotes || "").trim();
    const nextNotes = notesRaw ? notesRaw : undefined;

    onUpdate({
      title: nextTitle || item.title,
      dateFinished: nextDate
        ? nextDate
        : isUnknownFinishDate(item.dateFinished)
        ? UNKNOWN_FINISH_DATE
        : undefined,
      rating: nextRating,
      notes: nextNotes,
      posterOverrideUrl: draftPosterOverride.trim() || undefined,
    });

    setIsEditing(false);
  };

  const movieProg = getMovieProgressDefaults(item);

  const cur =
    item.type === "movie"
      ? movieProg.cur
      : typeof item.progressCurOverride === "number"
      ? item.progressCurOverride
      : item.progressCur;

  const total =
    item.type === "movie"
      ? movieProg.total
      : typeof item.progressTotalOverride === "number"
      ? item.progressTotalOverride
      : item.progressTotal;

  const progressText = progressLabel(item, cur, total);
  const incCur = () => onUpdate({ progressStep: 1 });
  const decCur = () => onUpdate({ progressStep: -1 });

  const isGame = item.type === "game";
  const hoursText = typeof item.hoursPlayed === "number" ? `${item.hoursPlayed.toFixed(1)}h` : "—";

  const hasLongNote = !!item.notes && item.notes.length > 120;
  const mobileDateLabel = finishDateDisplayLabel(item);
  const mobileRatingLabel = formatRatingValue(item.rating, ratingFormat);

  return (
    <>
      {showDetail ? (
        <MediaItemDetailModal
          item={item}
          ratingFormat={ratingFormat}
          friendsById={friendsById}
          onUpdate={onUpdate}
          onDelete={onDelete}
          onClose={() => setShowDetail(false)}
        />
      ) : null}

      {showFullNote ? (
        <StackDialog label={`Full note: ${item.title}`} onClose={() => setShowFullNote(false)}>
          <div className="stack-dialog-panel w-full max-w-2xl rounded-2xl bg-neutral-950 border border-neutral-800 shadow-2xl">
            <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b border-neutral-800">
              <div className="text-sm text-neutral-200 font-medium truncate">{item.title}</div>
              <button
                type="button"
                onClick={() => setShowFullNote(false)}
                className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
              >
                Close
              </button>
            </div>
            <div className="stack-dialog-body p-4">
              <div className="text-xs text-neutral-500 mb-2">Full note</div>
              <div className="text-sm text-neutral-200 whitespace-pre-wrap leading-relaxed">{item.notes || "—"}</div>
            </div>
          </div>
        </StackDialog>
      ) : null}

      <div className="stack-mobile-item-card rounded-2xl bg-neutral-950/72 ring-1 ring-neutral-800/80 overflow-hidden">
        <div className="sm:hidden p-3 space-y-3">
          <div className="flex gap-3 items-start">
            <button
              type="button"
              onClick={() => setShowDetail(true)}
              className="w-20 h-28 rounded-2xl overflow-hidden bg-neutral-950 border border-neutral-800 shrink-0 shadow-lg shadow-black/20"
              title="Open details"
            >
              {displayPoster ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img loading="lazy" decoding="async" src={displayPoster} alt={item.title} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full grid place-items-center text-[10px] text-neutral-600">No cover</div>
              )}
            </button>

            <div className="min-w-0 flex-1 space-y-2">
              {isEditing ? (
                <input
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-sm outline-none focus:border-neutral-500"
                  placeholder="Title"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setShowDetail(true)}
                  className="block w-full text-left text-base font-semibold leading-snug text-neutral-100 line-clamp-2"
                >
                  {item.title}
                </button>
              )}

              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {displayPrefs.showType ? (
                  <span className="px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-neutral-300">{TYPE_LABEL[item.type]}</span>
                ) : null}
                {displayPrefs.showRating ? (
                  <span className="px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-neutral-300">{mobileRatingLabel}</span>
                ) : null}
                {item.favorite ? (
                  <span className="px-2 py-1 rounded-lg bg-amber-400/10 border border-amber-400/20 text-neutral-200">Favorite</span>
                ) : null}
                {item.isPrivate ? (
                  <span className="px-2 py-1 rounded-lg bg-sky-400/10 border border-sky-400/20 text-neutral-200">Private</span>
                ) : null}
              </div>

              <select
                value={item.status}
                onChange={(e) => onUpdate({ status: e.target.value as Status })}
                className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-xs outline-none focus:border-neutral-500"
              >
                <option value="completed">Completed</option>
                <option value="in_progress">In Progress</option>
                <option value="planned">Planned</option>
                <option value="dropped">Dropped</option>
              </select>

              <div className="text-[11px] text-neutral-500">
                {isEditing ? (
                  <input
                    type="date"
                    min={item.releaseDate} value={draftDate}
                    onChange={(e) => setDraftDate(e.target.value)}
                    className="w-full rounded-lg bg-neutral-950 border border-neutral-800 px-2 py-1 text-xs outline-none focus:border-neutral-500"
                    title={"Date "+terms(item.type).past}
                  />
                ) : (
                  <span>{mobileDateLabel}</span>
                )}
                {(Number(item.rewatchCount ?? 0) || 0) > 0 ? (
                  <span className="text-neutral-300"> • {terms(item.type).again} x{Number(item.rewatchCount ?? 0) || 0}</span>
                ) : null}
              </div>
            </div>
          </div>

          {isEditing ? (
            <div className="space-y-3">
              <div>
                <div className="text-[11px] text-neutral-500 mb-1">Note</div>
                <textarea
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  rows={3}
                  className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-base outline-none focus:border-neutral-500 resize-none"
                  placeholder="Write a note…"
                />
              </div>
              <div>
                <div className="text-[11px] text-neutral-500 mb-1">Custom image URL</div>
                <input
                  value={draftPosterOverride}
                  onChange={(e) => setDraftPosterOverride(e.target.value)}
                  placeholder={item.posterUrl || "https://..."}
                  className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-base outline-none focus:border-neutral-500"
                />
                <div className="text-[10px] text-neutral-600 mt-1">Leave blank to use the original image.</div>
              </div>
            </div>
          ) : displayPrefs.showNotes && item.notes ? (
            <div className="rounded-2xl bg-white/[0.035] border border-white/10 px-3 py-2">
              <div className="text-xs text-neutral-300 line-clamp-3">{item.notes}</div>
              {hasLongNote ? (
                <button
                  type="button"
                  onClick={() => setShowFullNote(true)}
                  className="mt-2 text-[11px] px-2 py-1 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 text-neutral-200"
                >
                  Read full note
                </button>
              ) : null}
            </div>
          ) : null}

          {(displayPrefs.showTags && item.tags?.length) || withFriends.length ? (
            <div className="space-y-1">
              {displayPrefs.showTags && item.tags?.length ? (
                <div className="text-[11px] text-neutral-500 line-clamp-2">{displayTags(item.tags).join(" • ")}</div>
              ) : null}
              {withFriends.length ? (
                <div className="text-[11px] text-neutral-500 line-clamp-1">With: {withFriends.join(" • ")}</div>
              ) : null}
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-white/[0.035] border border-white/10 p-3">
              <div className="text-[11px] text-neutral-500 mb-1">Score</div>
              {!displayPrefs.showRating ? (
                <div className="text-sm text-neutral-600">Hidden</div>
              ) : isEditing ? (
                <input
                  value={draftRating}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "" || /^\d{0,2}(\.\d{0,1})?$/.test(v)) setDraftRating(v);
                  }}
                  placeholder="—"
                  className="w-full text-center rounded-lg bg-neutral-950 border border-neutral-800 px-2 py-1 text-xs outline-none focus:border-neutral-500"
                  title="Rating (0–10)"
                />
              ) : (
                <div className="text-sm text-neutral-200 tabular-nums">{mobileRatingLabel}</div>
              )}
            </div>

            <div className="rounded-2xl bg-white/[0.035] border border-white/10 p-3">
              <div className="text-[11px] text-neutral-500 mb-1">{isGame ? "Hours" : "Progress"}</div>
              <div className="text-sm text-neutral-200 tabular-nums">{displayPrefs.showProgress ? (isGame ? hoursText : progressText) : "Hidden"}</div>
            </div>
          </div>

          <div className="rounded-2xl bg-white/[0.035] border border-white/10 p-3">
            {isGame ? (
              <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 items-center">
                <span className="text-[11px] text-neutral-500">Hours</span>
                <input
                  type="number" inputMode="decimal"
                  min={0}
                  step="0.1"
                  value={typeof item.hoursPlayed === "number" ? item.hoursPlayed : ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "") return onUpdate({ hoursPlayed: undefined });
                    const n = Math.max(0, Number(v) || 0);
                    onUpdate({ hoursPlayed: n });
                  }}
                  className="w-full text-center rounded-lg bg-neutral-950 border border-neutral-800 px-2 py-1 text-xs outline-none focus:border-neutral-500"
                  placeholder="—"
                />
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] gap-2 items-center">
                  <button
                    type="button"
                    onClick={decCur}
                    className="h-10 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-lg"
                    aria-label="Decrease progress"
                    title="Decrease progress"
                  >
                    −
                  </button>

                  <div className="text-center text-sm text-neutral-200 tabular-nums whitespace-nowrap"><span className="progress-pulse" key={progressText}>{progressText}</span></div>

                  <button
                    type="button"
                    onClick={incCur}
                    className="h-10 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-lg"
                    aria-label="Increase progress"
                    title="Increase progress"
                  >
                    +
                  </button>
                </div>

                <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 items-center">
                  <span className="text-[11px] text-neutral-500">Total</span>
                  <input
                    type="number" inputMode="numeric"
                    min={0}
                    value={
                      item.type === "movie"
                        ? 1
                        : typeof item.progressTotalOverride === "number"
                        ? item.progressTotalOverride
                        : typeof item.progressTotal === "number"
                        ? item.progressTotal
                        : ""
                    }
                    onChange={(e) => {
                      if (item.type === "movie") return;
                      const v = e.target.value;
                      if (v === "") return onUpdate({ progressTotal: undefined, progressTotalOverride: undefined });
                      const n = Math.max(0, Number(v) || 0);
                      onUpdate({
                        progressTotalOverride: n,
                      });
                    }}
                    className="w-full text-center rounded-lg bg-neutral-950 border border-neutral-800 px-2 py-1 text-xs outline-none focus:border-neutral-500"
                    placeholder="—"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {isEditing ? (
              <>
                <button
                  type="button"
                  onClick={saveEdit}
                  className="text-xs px-3 py-2 rounded-xl bg-emerald-500/20 border border-emerald-500/30 hover:bg-emerald-500/25"
                  title="Save"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={cancelEdit}
                  className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                  title="Cancel"
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setShowDetail(true)}
                  className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                >
                  Details
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ favorite: !item.favorite })}
                  className={[
                    "text-xs px-3 py-2 rounded-xl border hover:bg-white/10",
                    item.favorite ? "bg-amber-400/15 border-amber-400/25" : "bg-white/5 border-white/10",
                  ].join(" ")}
                  aria-pressed={!!item.favorite}
                >
                  {item.favorite ? "Unfavorite" : "Favorite"}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ isPrivate: !item.isPrivate })}
                  className={[
                    "text-xs px-3 py-2 rounded-xl border hover:bg-white/10",
                    item.isPrivate ? "bg-sky-400/15 border-sky-400/25" : "bg-white/5 border-white/10",
                  ].join(" ")}
                  aria-pressed={!!item.isPrivate}
                >
                  {item.isPrivate ? "Private" : "Public"}
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  className="col-span-2 text-xs px-3 py-2 rounded-xl stack-bad hover:opacity-95"
                >
                  Delete
                </button>
              </>
            )}
          </div>
        </div>

        <div className="hidden sm:grid sm:grid-cols-[72px_minmax(0,1fr)_minmax(72px,12%)_minmax(72px,12%)_minmax(140px,20%)] gap-3 p-3 items-center">
          <button
            type="button"
            onClick={() => setShowDetail(true)}
            className="w-[72px] h-[96px] rounded-xl overflow-hidden bg-neutral-950 border border-neutral-800 block"
            title="Open details"
          >
            {displayPoster ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img loading="lazy" decoding="async" src={displayPoster} alt={item.title} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full grid place-items-center text-[10px] text-neutral-600">No cover</div>
            )}
          </button>

          <div className="min-w-0">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                {isEditing ? (
                  <input
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    className="w-full rounded-lg bg-neutral-950 border border-neutral-800 px-2 py-1 text-sm outline-none focus:border-neutral-500"
                    placeholder="Title"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowDetail(true)}
                    className="font-semibold truncate text-left hover:text-neutral-50 max-w-full"
                  >
                    {item.title}
                  </button>
                )}

                <div className="text-xs text-neutral-400 mt-1 flex flex-wrap items-center gap-2">
                  <span>Status:</span>
                  <select
                    value={item.status}
                    onChange={(e) => onUpdate({ status: e.target.value as Status })}
                    className="rounded-md bg-neutral-950 border border-neutral-800 px-2 py-[2px] text-xs outline-none focus:border-neutral-500"
                  >
                    <option value="completed">Completed</option>
                    <option value="in_progress">In Progress</option>
                    <option value="planned">Planned</option>
                    <option value="dropped">Dropped</option>
                  </select>

                  <span className="text-neutral-600">•</span>

                  {isEditing ? (
                    <input
                      type="date"
                      min={item.releaseDate} value={draftDate}
                      onChange={(e) => setDraftDate(e.target.value)}
                      className="rounded-md bg-neutral-950 border border-neutral-800 px-2 py-[2px] text-xs outline-none focus:border-neutral-500"
                      title={"Date "+terms(item.type).past}
                    />
                  ) : item.dateFinished || item.importYearMonth ? (
                    <span className="text-neutral-500">{finishDateDisplayLabel(item)}</span>
                  ) : (
                    <span className="text-neutral-600">No date</span>
                  )}

                  {(Number(item.rewatchCount ?? 0) || 0) > 0 ? (
                    <>
                      <span className="text-neutral-600">•</span>
                      <span className="text-neutral-300">{terms(item.type).again} x{Number(item.rewatchCount ?? 0) || 0}</span>
                    </>
                  ) : null}
                </div>

                {isEditing ? (
                  <div className="mt-2 space-y-3">
                    <div>
                      <div className="text-[11px] text-neutral-500 mb-1">Note</div>
                      <textarea
                        value={draftNotes}
                        onChange={(e) => setDraftNotes(e.target.value)}
                        rows={3}
                        className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-base sm:text-sm outline-none focus:border-neutral-500 resize-none"
                        placeholder="Write a note…"
                      />
                    </div>
                    <div>
                      <div className="text-[11px] text-neutral-500 mb-1">Custom image URL</div>
                      <input
                        value={draftPosterOverride}
                        onChange={(e) => setDraftPosterOverride(e.target.value)}
                        placeholder={item.posterUrl || "https://..."}
                        className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-base sm:text-sm outline-none focus:border-neutral-500"
                      />
                      <div className="text-[10px] text-neutral-600 mt-1">Leave blank to use the original image.</div>
                    </div>
                  </div>
                ) : displayPrefs.showNotes && item.notes ? (
                  <div className="mt-2">
                    <div className="text-xs text-neutral-300 line-clamp-2">{item.notes}</div>
                    <div className="mt-1 flex items-center gap-2">
                      {hasLongNote ? (
                        <button
                          type="button"
                          onClick={() => setShowFullNote(true)}
                          className="text-[11px] px-2 py-1 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 text-neutral-200"
                        >
                          Read full note
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {displayPrefs.showTags && item.tags?.length ? (
                  <div className="text-[11px] text-neutral-500 mt-1 truncate">{displayTags(item.tags).join(" • ")}</div>
                ) : null}

                {withFriends.length ? (
                  <div className="text-[11px] text-neutral-500 mt-1 truncate">With: {withFriends.join(" • ")}</div>
                ) : null}

                <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                  {item.favorite ? (
                    <span className="px-2 py-1 rounded-lg bg-amber-400/10 border border-amber-400/20 text-neutral-200">Favorite</span>
                  ) : null}
                  {item.isPrivate ? (
                    <span className="px-2 py-1 rounded-lg bg-sky-400/10 border border-sky-400/20 text-neutral-200">Private</span>
                  ) : null}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {isEditing ? (
                    <>
                      <button
                        type="button"
                        onClick={saveEdit}
                        className="text-xs px-3 py-2 rounded-xl bg-emerald-500/20 border border-emerald-500/30 hover:bg-emerald-500/25"
                        title="Save"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={cancelEdit}
                        className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                        title="Cancel"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onUpdate({ favorite: !item.favorite })}
                        className={[
                          "text-xs px-3 py-2 rounded-xl border hover:bg-white/10",
                          item.favorite ? "bg-amber-400/15 border-amber-400/25" : "bg-white/5 border-white/10",
                        ].join(" ")}
                        title={item.favorite ? "Remove favorite" : "Mark favorite"}
                        aria-pressed={!!item.favorite}
                      >
                        {item.favorite ? "★" : "☆"}
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdate({ isPrivate: !item.isPrivate })}
                        className={[
                          "text-xs px-3 py-2 rounded-xl border hover:bg-white/10",
                          item.isPrivate ? "bg-sky-400/15 border-sky-400/25" : "bg-white/5 border-white/10",
                        ].join(" ")}
                        title={item.isPrivate ? "Make visible to friends later" : "Mark private"}
                        aria-pressed={!!item.isPrivate}
                      >
                        {item.isPrivate ? "Private" : "Public"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsEditing(true)}
                        className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                        title="Edit"
                      >
                        Edit
                      </button>
                      <button
                        onClick={onDelete}
                        className="text-xs px-3 py-2 rounded-xl stack-bad hover:opacity-95"
                        title="Delete"
                        type="button"
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="text-center text-sm text-neutral-300 tabular-nums">
            {isEditing ? (
              <input
                value={draftRating}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === "" || /^\d{0,2}(\.\d{0,1})?$/.test(v)) setDraftRating(v);
                }}
                placeholder="—"
                className="w-[5.5rem] text-center rounded-lg bg-neutral-950 border border-neutral-800 px-2 py-1 text-xs outline-none focus:border-neutral-500"
                title="Rating (0–10)"
              />
            ) : displayPrefs.showRating ? (
              formatRatingValue(item.rating, ratingFormat)
            ) : (
              "—"
            )}
          </div>

          <div className="text-center text-sm text-neutral-300">{displayPrefs.showType ? TYPE_LABEL[item.type] : "—"}</div>

          <div className="text-center w-full">
            {!displayPrefs.showProgress ? (
              <div className="text-sm text-neutral-600">—</div>
            ) : isGame ? (
              <>
                <div className="text-sm text-neutral-200 tabular-nums whitespace-nowrap">{hoursText}</div>

                <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                  <span className="text-[11px] text-neutral-500">Hours</span>
                  <input
                    type="number" inputMode="decimal"
                    min={0}
                    step="0.1"
                    value={typeof item.hoursPlayed === "number" ? item.hoursPlayed : ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === "") return onUpdate({ hoursPlayed: undefined });
                      const n = Math.max(0, Number(v) || 0);
                      onUpdate({ hoursPlayed: n });
                    }}
                    className="w-[min(6rem,100%)] text-center rounded-lg bg-neutral-950 border border-neutral-800 px-2 py-1 text-xs outline-none focus:border-neutral-500"
                    placeholder="—"
                  />
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={decCur}
                    className="h-[2.1rem] w-[2.1rem] rounded-lg bg-white/5 border border-white/10 hover:bg-white/10"
                    aria-label="Decrease progress"
                    title="Decrease progress"
                  >
                    −
                  </button>

                  <div className="min-w-0 px-2 text-sm text-neutral-200 tabular-nums whitespace-nowrap"><span className="progress-pulse" key={progressText}>{progressText}</span></div>

                  <button
                    type="button"
                    onClick={incCur}
                    className="h-[2.1rem] w-[2.1rem] rounded-lg bg-white/5 border border-white/10 hover:bg-white/10"
                    aria-label="Increase progress"
                    title="Increase progress"
                  >
                    +
                  </button>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                  <span className="text-[11px] text-neutral-500">Total</span>
                  <input
                    type="number" inputMode="numeric"
                    min={0}
                    value={
                      item.type === "movie"
                        ? 1
                        : typeof item.progressTotalOverride === "number"
                        ? item.progressTotalOverride
                        : typeof item.progressTotal === "number"
                        ? item.progressTotal
                        : ""
                    }
                    onChange={(e) => {
                      if (item.type === "movie") return;
                      const v = e.target.value;
                      if (v === "") return onUpdate({ progressTotal: undefined, progressTotalOverride: undefined });
                      const n = Math.max(0, Number(v) || 0);
                      onUpdate({
                        progressTotalOverride: n,
                      });
                    }}
                    className="w-[min(6rem,100%)] text-center rounded-lg bg-neutral-950 border border-neutral-800 px-2 py-1 text-xs outline-none focus:border-neutral-500"
                    placeholder="—"
                  />
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

/* ================= DRAGGABLE CARD (BOARD) ================= */

function CardDraggable({
  item,
  onDelete,
  onUpdate,
  friendsById,
  ratingFormat = "ten",
}: {
  item: MediaItem;
  onDelete: () => void;
  onUpdate: (patch: ItemChange) => void;
  friendsById?: Map<string, string>;
  ratingFormat?: RatingFormat;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: item.id });

  const style: React.CSSProperties = transform
    ? {
        transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
      }
    : {};

  const displayPoster = item.posterOverrideUrl || item.posterUrl;
  const withFriends = (item.withFriendIds ?? [])
    .map((id) => friendsById?.get(id) ?? id)
    .filter(Boolean);

  const movieProg = getMovieProgressDefaults(item);
  const cur =
    item.type === "movie"
      ? movieProg.cur
      : typeof item.progressCurOverride === "number"
      ? item.progressCurOverride
      : item.progressCur;
  const total =
    item.type === "movie"
      ? movieProg.total
      : typeof item.progressTotalOverride === "number"
      ? item.progressTotalOverride
      : item.progressTotal;

  const progressText = progressLabel(item, cur, total);

  const [showNote, setShowNote] = React.useState(false);
  const [showDetail, setShowDetail] = React.useState(false);
  const [draftNote, setDraftNote] = React.useState(item.notes ?? "");

  useEffect(() => {
    if (showNote) return;
    setDraftNote(item.notes ?? "");
  }, [item.notes, showNote]);

  return (
    <>
      {showDetail ? (
        <MediaItemDetailModal
          item={item}
          ratingFormat={ratingFormat}
          friendsById={friendsById}
          onUpdate={onUpdate}
          onDelete={onDelete}
          onClose={() => setShowDetail(false)}
        />
      ) : null}

      {showNote ? (
        <StackDialog label={`Edit note: ${item.title}`} onClose={() => setShowNote(false)}>
          <div className="stack-dialog-panel w-full max-w-2xl rounded-2xl bg-neutral-950 border border-neutral-800 shadow-2xl">
            <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b border-neutral-800">
              <div className="text-sm text-neutral-200 font-medium truncate">Note — {item.title}</div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = draftNote.trim();
                    onUpdate({ notes: trimmed ? trimmed : undefined });
                    setShowNote(false);
                  }}
                  className="text-xs px-3 py-2 rounded-xl bg-emerald-500/20 border border-emerald-500/30 hover:bg-emerald-500/25"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setShowNote(false)}
                  className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="stack-dialog-body p-4 space-y-2">
              <div className="text-[11px] text-neutral-500">Edit note</div>
              <textarea
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                rows={8}
                className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-base sm:text-sm outline-none focus:border-neutral-500 resize-none"
                placeholder="Write anything you want to remember…"
              />

              <div className="flex items-center justify-between gap-3">
                <div className="text-[11px] text-neutral-600">Leave blank + Save to remove the note.</div>
                {item.notes ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftNote("");
                      onUpdate({ notes: undefined });
                      setShowNote(false);
                    }}
                    className="text-xs px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/20 hover:bg-red-500/20"
                  >
                    Clear note
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </StackDialog>
      ) : null}

      <div
        ref={setNodeRef}
        style={style}
        className={[
          "stack-mobile-item-card rounded-2xl bg-neutral-950/74 border border-neutral-800 shadow-sm overflow-hidden",
          isDragging ? "opacity-70" : "opacity-100",
        ].join(" ")}
      >
        <div
          className="flex items-center justify-between gap-2 px-3 py-2 bg-neutral-950 border-b border-neutral-800"
          {...listeners}
          {...attributes}
          style={{ cursor: "grab", touchAction: "none" }}
        >
          <div className="text-xs text-neutral-500">Drag</div>
          <div className="text-xs text-neutral-400">{TYPE_LABEL[item.type]}</div>
        </div>

        <div className="p-4 flex gap-4">
          <div className="shrink-0 space-y-2">
            <button
              type="button"
              onClick={() => setShowDetail(true)}
              className="w-16 h-20 rounded-xl overflow-hidden bg-neutral-900 border border-neutral-800 block"
              title="Open details"
            >
              {displayPoster ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img loading="lazy" decoding="async" src={displayPoster} alt={item.title} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full grid place-items-center text-[10px] text-neutral-600">—</div>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowNote(true)}
              className={[
                "w-16 rounded-lg px-2 py-1 text-[11px] border transition",
                item.notes
                  ? "bg-white/10 border-white/10 hover:bg-white/15 text-neutral-200"
                  : "bg-white/5 border-white/10 hover:bg-white/10 text-neutral-400",
              ].join(" ")}
              title={item.notes ? "View/Edit note" : "Add note"}
            >
              Note ≡
            </button>
          </div>

          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setShowDetail(true)}
              className="font-semibold text-base text-neutral-200 truncate text-left hover:text-neutral-50 max-w-full"
            >
              {item.title}
            </button>

            <div className="text-[11px] text-neutral-500 mt-1">
              {item.type === "game"
                ? `Hours: ${typeof item.hoursPlayed === "number" ? `${item.hoursPlayed.toFixed(1)}h` : "—"}`
                : `Progress: ${progressText}`}
              {(Number(item.rewatchCount ?? 0) || 0) > 0 ? ` • ${terms(item.type).again} x${Number(item.rewatchCount ?? 0) || 0}` : ""}
            </div>

            <div className="text-[11px] text-neutral-500 mt-1">Score: {formatRatingValue(item.rating, ratingFormat)}</div>

            {item.notes ? (
              <div className="text-[11px] text-neutral-400 mt-1 line-clamp-1">{item.notes}</div>
            ) : null}

            {withFriends.length ? (
              <div className="text-[11px] text-neutral-500 mt-1 line-clamp-1">With: {withFriends.join(" • ")}</div>
            ) : null}

            <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
              {item.favorite ? (
                <span className="px-2 py-1 rounded-lg bg-amber-400/10 border border-amber-400/20 text-neutral-200">Favorite</span>
              ) : null}
              {item.isPrivate ? (
                <span className="px-2 py-1 rounded-lg bg-sky-400/10 border border-sky-400/20 text-neutral-200">Private</span>
              ) : null}
            </div>

            <div className="mt-3 pt-3 border-t border-white/10 space-y-2">
              <label className="block">
                <div className="text-[11px] text-neutral-500 mb-1">Status</div>
                <select
                  value={item.status}
                  onChange={(e) => onUpdate({ status: e.target.value as Status })}
                  className="w-full rounded-lg bg-neutral-950 border border-neutral-800 px-2 py-1.5 text-xs outline-none focus:border-neutral-500"
                >
                  <option value="completed">Completed</option>
                  <option value="in_progress">In Progress</option>
                  <option value="planned">Planned</option>
                  <option value="dropped">Dropped</option>
                </select>
              </label>

              <div className="flex flex-wrap items-center justify-start gap-2">
                <button
                  type="button"
                  onClick={() => onUpdate({ favorite: !item.favorite })}
                  className={[
                    "text-xs px-2.5 py-1.5 rounded-lg border hover:bg-white/10",
                    item.favorite ? "bg-amber-400/15 border-amber-400/25" : "bg-white/5 border-white/10",
                  ].join(" ")}
                  title={item.favorite ? "Remove favorite" : "Mark favorite"}
                  aria-pressed={!!item.favorite}
                >
                  {item.favorite ? "★" : "☆"}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ isPrivate: !item.isPrivate })}
                  className={[
                    "text-xs px-2.5 py-1.5 rounded-lg border hover:bg-white/10",
                    item.isPrivate ? "bg-sky-400/15 border-sky-400/25" : "bg-white/5 border-white/10",
                  ].join(" ")}
                  title={item.isPrivate ? "Make visible to friends later" : "Mark private"}
                  aria-pressed={!!item.isPrivate}
                >
                  {item.isPrivate ? "Private" : "Public"}
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  className="text-xs px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/20 hover:bg-red-500/20"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/* ================= FRIEND READ-ONLY PROFILE VIEW ================= */

function readOnlyProgressLabel(item: MediaItem) {
  if (item.type === "game") {
    return typeof item.hoursPlayed === "number" ? `${item.hoursPlayed.toFixed(1)}h` : "—";
  }

  const {cur, total} = getMovieProgressDefaults(completeProgress(item));
  return progressLabel(item, cur, total);
}

function MediaItemDetailModal({
  item,
  ratingFormat,
  privacy = profilePrivacyFromSettings(),
  friendsById,
  onClose,
  onUpdate,
  onDelete,
  initialEditing = false,
}: {
  item: MediaItem;
  ratingFormat: RatingFormat;
  privacy?: ProfilePrivacyOptions;
  friendsById?: Map<string, string>;
  onClose: () => void;
  onUpdate?: (patch: ItemChange) => void;
  onDelete?: () => void;
  initialEditing?: boolean;
}) {
  const withFriends = (item.withFriendIds ?? [])
    .map((id) => friendsById?.get(id) ?? id)
    .filter(Boolean);

  const movieProgress = getMovieProgressDefaults(item);
  const effectiveProgressCur =
    item.type === "movie"
      ? movieProgress.cur
      : typeof item.progressCurOverride === "number"
      ? item.progressCurOverride
      : item.progressCur;
  const effectiveProgressTotal =
    item.type === "movie"
      ? movieProgress.total
      : typeof item.progressTotalOverride === "number"
      ? item.progressTotalOverride
      : item.progressTotal;

  const [isEditing, setIsEditing] = React.useState(!!initialEditing);
  const [draftTitle, setDraftTitle] = React.useState(item.title);
  const [draftStatus, setDraftStatus] = React.useState<Status>(item.status);
  const [draftDate, setDraftDate] = React.useState(finishDateInputValue(item.dateFinished));
  const [draftRating, setDraftRating] = React.useState(
    typeof item.rating === "number" ? String(item.rating) : ""
  );
  const [draftNotes, setDraftNotes] = React.useState(item.notes ?? "");
  const [draftTags, setDraftTags] = React.useState(displayTags(item.tags ?? []).join(", "));
  const [draftPosterOverride, setDraftPosterOverride] = React.useState(
    item.posterOverrideUrl ?? ""
  );
  const [draftRewatchCount, setDraftRewatchCount] = React.useState(
    String(Math.max(0, Number(item.rewatchCount ?? 0) || 0))
  );
  const [draftProgressCur, setDraftProgressCur] = React.useState(
    typeof effectiveProgressCur === "number" ? String(effectiveProgressCur) : ""
  );
  const [draftProgressTotal, setDraftProgressTotal] = React.useState(
    typeof effectiveProgressTotal === "number" ? String(effectiveProgressTotal) : ""
  );
  const [draftHoursPlayed, setDraftHoursPlayed] = React.useState(
    typeof item.hoursPlayed === "number" ? String(item.hoursPlayed) : ""
  );

  const resetDrafts = () => {
    const latestMovieProgress = getMovieProgressDefaults(item);
    const latestCur =
      item.type === "movie"
        ? latestMovieProgress.cur
        : typeof item.progressCurOverride === "number"
        ? item.progressCurOverride
        : item.progressCur;
    const latestTotal =
      item.type === "movie"
        ? latestMovieProgress.total
        : typeof item.progressTotalOverride === "number"
        ? item.progressTotalOverride
        : item.progressTotal;

    setDraftTitle(item.title);
    setDraftStatus(item.status);
    setDraftDate(finishDateInputValue(item.dateFinished));
    setDraftRating(typeof item.rating === "number" ? String(item.rating) : "");
    setDraftNotes(item.notes ?? "");
    setDraftTags(displayTags(item.tags ?? []).join(", "));
    setDraftPosterOverride(item.posterOverrideUrl ?? "");
    setDraftRewatchCount(String(Math.max(0, Number(item.rewatchCount ?? 0) || 0)));
    setDraftProgressCur(typeof latestCur === "number" ? String(latestCur) : "");
    setDraftProgressTotal(typeof latestTotal === "number" ? String(latestTotal) : "");
    setDraftHoursPlayed(typeof item.hoursPlayed === "number" ? String(item.hoursPlayed) : "");
  };

  useEffect(() => {
    if (isEditing) return;
    resetDrafts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    item.id,
    item.title,
    item.status,
    item.dateFinished,
    item.rating,
    item.notes,
    item.tags,
    item.posterOverrideUrl,
    item.rewatchCount,
    item.progressCur,
    item.progressTotal,
    item.progressCurOverride,
    item.progressTotalOverride,
    item.hoursPlayed,
    isEditing,
  ]);

  const cancelEditing = () => {
    resetDrafts();
    setIsEditing(false);
  };

  const saveEditing = () => {
    if(item.releaseDate&&draftDate&&draftDate!==item.dateFinished&&draftDate<item.releaseDate){
      window.alert("Choose a date on or after "+item.releaseDate);return;
    }
    if (!onUpdate) return;

    const cleanTitle = draftTitle.trim() || item.title;
    const cleanDate = draftDate.trim();
    const cleanNotes = draftNotes.trim();
    const cleanPosterOverride = draftPosterOverride.trim();
    const nextTags = draftTags===displayTags(item.tags??[]).join(", ") ? item.tags : uniqTags(
      draftTags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
    );

    const ratingRaw = draftRating.trim();
    const ratingNumber = ratingRaw === "" ? undefined : Number(ratingRaw);
    const nextRating =
      typeof ratingNumber === "number" && Number.isFinite(ratingNumber)
        ? clamp(ratingNumber, 0, 10)
        : undefined;

    const rewatchNumber = Math.max(
      0,
      Math.floor(Number(draftRewatchCount.trim() || "0") || 0)
    );

    const patch: Partial<MediaItem> = {
      title: cleanTitle,
      status: draftStatus,
      dateFinished: cleanDate
        ? cleanDate
        : isUnknownFinishDate(item.dateFinished)
        ? UNKNOWN_FINISH_DATE
        : undefined,
      rating: nextRating,
      notes: cleanNotes || undefined,
      tags: nextTags,
      posterOverrideUrl: cleanPosterOverride || undefined,
      rewatchCount: rewatchNumber,
    };

    if (item.type === "game") {
      const hoursRaw = draftHoursPlayed.trim();
      const hoursNumber = hoursRaw === "" ? undefined : Number(hoursRaw);
      patch.hoursPlayed =
        typeof hoursNumber === "number" && Number.isFinite(hoursNumber)
          ? Math.max(0, hoursNumber)
          : undefined;
    } else if (item.type === "movie") {
      patch.progressTotal = 1;
      patch.progressCur = draftStatus === "completed" ? 1 : clamp(Number(draftProgressCur || 0) || 0, 0, 1);
      patch.progressCurOverride = undefined;
      patch.progressTotalOverride = undefined;
    } else {
      const curRaw = draftProgressCur.trim();
      const totalRaw = draftProgressTotal.trim();
      const curNumber = curRaw === "" ? undefined : Number(curRaw);
      const totalNumber = totalRaw === "" ? undefined : Number(totalRaw);

      patch.progressCurOverride =
        typeof curNumber === "number" && Number.isFinite(curNumber)
          ? Math.max(0, curNumber)
          : undefined;
      patch.progressTotalOverride =
        typeof totalNumber === "number" && Number.isFinite(totalNumber)
          ? Math.max(0, totalNumber)
          : undefined;
    }

    onUpdate(patch);
    setIsEditing(false);
  };

  const displayPoster = isEditing
    ? draftPosterOverride.trim() || item.posterUrl
    : item.posterOverrideUrl || item.posterUrl;

  return (
    <StackDialog label={`${item.title} details`} onClose={onClose} sheet>
      <div className="stack-dialog-panel stack-detail-panel w-full max-w-4xl rounded-t-3xl sm:rounded-3xl bg-[#080b12] border border-white/10 shadow-2xl">
        <div className="stack-detail-header shrink-0">
        <div className="stack-detail-title shrink-0 flex items-center justify-between gap-2 px-3 sm:px-5 py-3 border-b border-white/10 bg-black/20">
          <div className="min-w-0">
            <div className="text-sm text-neutral-100 font-medium truncate">
              {isEditing ? "Edit entry" : item.title}
            </div>
            <div className="text-[11px] text-neutral-500">
              {TYPE_LABEL[item.type]} • {item.status.replace("_", " ")}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isEditing && onUpdate ? (
              <button type="button" onClick={saveEditing} className="stack-browser-header-save sm:hidden min-h-11 shrink-0 text-xs px-3 rounded-xl stack-good border">Save changes</button>
            ) : null}
            {!isEditing && onUpdate ? (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="text-xs px-3 py-2 rounded-xl bg-white/8 border border-white/10 hover:bg-white/12"
              >
                Edit
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
            >
              Close
            </button>
          </div>
        </div>

        {isEditing && onUpdate ? (
          <div className="stack-app-edit-actions border-b border-white/10 bg-[#080b12]">
            <button type="button" onClick={saveEditing} className="flex-1 text-sm px-3 py-2 rounded-xl stack-good border">
              Save changes
            </button>
            <button type="button" onClick={cancelEditing} className="flex-1 text-sm px-3 py-2 rounded-xl bg-white/5 border border-white/10">
              Cancel
            </button>
          </div>
        ) : null}
        </div>

        <div className="stack-dialog-body p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-[180px_minmax(0,1fr)] gap-5 content-start">
          <div className="space-y-3">
            <div className="w-36 sm:w-full max-w-[190px] mx-auto sm:mx-0 aspect-[2/3] rounded-2xl overflow-hidden bg-neutral-900 border border-white/10 shadow-lg shadow-black/20">
              {displayPoster ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img loading="lazy" decoding="async" src={displayPoster} alt={item.title} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full grid place-items-center text-xs text-neutral-600">
                  No cover
                </div>
              )}
            </div>

            {isEditing ? (
              <div className="space-y-2">
                <label className="block">
                  <div className="text-[11px] text-neutral-500 mb-1">Image URL</div>
                  <input
                    value={draftPosterOverride}
                    onChange={(e) => setDraftPosterOverride(e.target.value)}
                    placeholder={item.posterUrl || "https://..."}
                    className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-xs outline-none focus:border-neutral-500"
                  />
                </label>
                <div className="text-[10px] text-neutral-600 leading-relaxed">
                  Set a custom poster URL for this entry. Leave it blank to use the original artwork.
                </div>
                {draftPosterOverride.trim() ? (
                  <button
                    type="button"
                    onClick={() => setDraftPosterOverride("")}
                    className="w-full text-[11px] px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                  >
                    Use original image
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="min-w-0 space-y-3">
            {isEditing ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block sm:col-span-2">
                    <div className="text-xs text-neutral-500 mb-1">Title</div>
                    <input
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2.5 text-sm outline-none focus:border-neutral-500"
                    />
                  </label>

                  <label className="block">
                    <div className="text-xs text-neutral-500 mb-1">Status</div>
                    <select
                      value={draftStatus}
                      onChange={(e) => {
                        const status = e.target.value as Status;
                        if (item.status === "completed" && status === "in_progress" &&
                            Number(draftProgressTotal) > 0 && Number(draftProgressCur) >= Number(draftProgressTotal)) {
                          setDraftProgressCur("0");
                        }
                        setDraftStatus(status);
                      }}
                      className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2.5 text-sm outline-none focus:border-neutral-500"
                    >
                      <option value="completed">Completed</option>
                      <option value="in_progress">In Progress</option>
                      <option value="planned">Planned</option>
                      <option value="dropped">Dropped</option>
                    </select>
                  </label>

                  <label className="block">
                    <div className="text-xs text-neutral-500 mb-1">Date {terms(item.type).past}</div>
                    <input
                      type="date"
                      min={item.releaseDate} value={draftDate}
                      onChange={(e) => setDraftDate(e.target.value)}
                      className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2.5 text-sm outline-none focus:border-neutral-500"
                    />
                  </label>

                  <label className="block">
                    <div className="text-xs text-neutral-500 mb-1">Rating (0–10)</div>
                    <input
                      inputMode="decimal"
                      value={draftRating}
                      onChange={(e) => {
                        const value = e.target.value;
                        if (value === "" || /^\d{0,2}(\.\d{0,1})?$/.test(value)) {
                          setDraftRating(value);
                        }
                      }}
                      className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2.5 text-sm outline-none focus:border-neutral-500"
                      placeholder="—"
                    />
                  </label>

                  <label className="block">
                    <div className="text-xs text-neutral-500 mb-1">{terms(item.type).again} count</div>
                    <input
                      type="number" inputMode="numeric"
                      min={0}
                      step={1}
                      value={draftRewatchCount}
                      onChange={(e) => setDraftRewatchCount(e.target.value)}
                      className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2.5 text-sm outline-none focus:border-neutral-500"
                    />
                  </label>

                  {item.type === "game" ? (
                    <label className="block sm:col-span-2">
                      <div className="text-xs text-neutral-500 mb-1">Hours played</div>
                      <input
                        type="number" inputMode="decimal"
                        min={0}
                        step="0.1"
                        value={draftHoursPlayed}
                        onChange={(e) => setDraftHoursPlayed(e.target.value)}
                        className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2.5 text-sm outline-none focus:border-neutral-500"
                        placeholder="—"
                      />
                    </label>
                  ) : item.type === "movie" ? (
                    <label className="block sm:col-span-2">
                      <div className="text-xs text-neutral-500 mb-1">Progress</div>
                      <select
                        value={draftStatus === "completed" ? "1" : draftProgressCur || "0"}
                        onChange={(e) => setDraftProgressCur(e.target.value)}
                        className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2.5 text-sm outline-none focus:border-neutral-500"
                        disabled={draftStatus === "completed"}
                      >
                        <option value="0">0 / 1</option>
                        <option value="1">1 / 1</option>
                      </select>
                    </label>
                  ) : (
                    <>
                      <label className="block">
                        <div className="text-xs text-neutral-500 mb-1">Progress</div>
                        <input
                          type="number" inputMode="numeric"
                          min={0}
                          value={draftStatus === "completed" && Number(draftProgressTotal) > 0
                            ? String(Math.max(Number(draftProgressCur) || 0, Number(draftProgressTotal)))
                            : draftProgressCur}
                          disabled={draftStatus === "completed" && Number(draftProgressTotal) > 0}
                          onChange={(e) => setDraftProgressCur(e.target.value)}
                          className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2.5 text-sm outline-none focus:border-neutral-500"
                          placeholder="Current"
                        />
                      </label>
                      <label className="block">
                        <div className="text-xs text-neutral-500 mb-1">Total</div>
                        <input
                          type="number" inputMode="numeric"
                          min={0}
                          value={draftProgressTotal}
                          onChange={(e) => setDraftProgressTotal(e.target.value)}
                          className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2.5 text-sm outline-none focus:border-neutral-500"
                          placeholder="Total"
                        />
                      </label>
                    </>
                  )}
                </div>

                <details className="ui-fold"><summary>Notes and tags</summary><div className="space-y-3">
                <label className="block">
                  <div className="text-xs text-neutral-500 mb-1">Notes</div>
                  <textarea
                    value={draftNotes}
                    onChange={(e) => setDraftNotes(e.target.value)}
                    rows={5}
                    className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2.5 text-base sm:text-sm outline-none focus:border-neutral-500 resize-y"
                    placeholder="Write anything you want to remember…"
                  />
                </label>

                <label className="block">
                  <div className="text-xs text-neutral-500 mb-1">Tags</div>
                  <input
                    value={draftTags}
                    onChange={(e) => setDraftTags(e.target.value)}
                    className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2.5 text-sm outline-none focus:border-neutral-500"
                    placeholder="Action, Fantasy, Family"
                  />
                  <div className="text-[10px] text-neutral-600 mt-1">
                    Separate tags with commas.
                  </div>
                </label>
                </div></details>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                  <MiniStat label="Status" value={item.status.replace("_", " ")} />
                  <MiniStat label="Type" value={TYPE_LABEL[item.type]} />
                  <MiniStat
                    label={item.type === "game" ? "Hours" : "Progress"}
                    value={readOnlyProgressLabel(item)}
                  />
                  <MiniStat
                    label="Rating"
                    value={
                      privacy.showRatings
                        ? formatRatingValue(item.rating, ratingFormat)
                        : "Hidden"
                    }
                  />
                </div>

                <div className="rounded-2xl bg-neutral-900/40 border border-white/10 px-3 py-3 text-sm text-neutral-300">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-neutral-400">
                    <div>
                      Date {terms(item.type).past}:{" "}
                      <span className="text-neutral-200">{finishDateDisplayLabel(item, "—")}</span>
                    </div>
                    <div>
                      Updated:{" "}
                      <span className="text-neutral-200">
                        {safeDateLabel(item.updatedAt ?? item.createdAt)}
                      </span>
                    </div>
                    <div>
                      {terms(item.type).again} count:{" "}
                      <span className="text-neutral-200">
                        {Number(item.rewatchCount ?? 0) || 0}
                      </span>
                    </div>
                    <div>
                      Visibility:{" "}
                      <span className="text-neutral-200">
                        {item.isPrivate ? "Private" : "Public"}
                      </span>
                    </div>
                  </div>
                </div>

                {privacy.showNotes ? (
                  <div className="rounded-2xl bg-neutral-900/40 border border-white/10 px-3 py-3">
                    <div className="text-xs text-neutral-500 mb-1">Notes</div>
                    <div className="text-sm text-neutral-200 whitespace-pre-wrap leading-relaxed">
                      {item.notes || "No notes yet."}
                    </div>
                  </div>
                ) : null}

                {privacy.showTags ? (
                  <div className="rounded-2xl bg-neutral-900/40 border border-white/10 px-3 py-3">
                    <div className="text-xs text-neutral-500 mb-2">Tags</div>
                    {item.tags?.length ? (
                      <div className="flex flex-wrap gap-2">
                        {displayTags(item.tags).map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-xs text-neutral-200"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-sm text-neutral-500">No tags yet.</div>
                    )}
                  </div>
                ) : null}

                {withFriends.length ? (
                  <div className="text-xs text-neutral-500">
                    With: {withFriends.join(" • ")}
                  </div>
                ) : null}
              </>
            )}

            {!isEditing && (onUpdate || onDelete) ? (
              <div className="flex flex-wrap gap-2 pt-3 pb-1 border-t border-white/10">
                  <>
                    {onUpdate ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onUpdate({ favorite: !item.favorite })}
                          className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                        >
                          {item.favorite ? "Remove favorite" : "Favorite"}
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdate({ isPrivate: !item.isPrivate })}
                          className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
                        >
                          {item.isPrivate ? "Make public" : "Make private"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsEditing(true)}
                          className="text-xs px-3 py-2 rounded-xl bg-white/10 border border-white/15 hover:bg-white/15"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdate({ status: "completed" })}
                          className="text-xs px-3 py-2 rounded-xl stack-good border hover:opacity-95"
                        >
                          Mark completed
                        </button>
                      </>
                    ) : null}

                    {onDelete ? (
                      <button
                        type="button"
                        onClick={() => {
                          onDelete();
                          onClose();
                        }}
                        className="text-xs px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/20 hover:bg-red-500/20"
                      >
                        Delete
                      </button>
                    ) : null}
                  </>
              </div>
            ) : null}
          </div>
        </div>
        {isEditing && onUpdate ? (
          <div className="stack-dialog-actions flex flex-wrap gap-2 p-3 sm:px-5 border-t border-white/10 bg-[#080b12]">
            <button
              type="button"
              onClick={saveEditing}
              className="flex-1 sm:flex-none text-sm px-4 py-2.5 rounded-xl stack-good border hover:opacity-95"
            >
              Save changes
            </button>
            <button
              type="button"
              onClick={cancelEditing}
              className="flex-1 sm:flex-none text-sm px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
            >
              Cancel
            </button>
          </div>
        ) : null}
      </div>
    </StackDialog>
  );
}

function FriendReadOnlyBoardView({
  items,
  ratingFormat,
  privacy = profilePrivacyFromSettings(),
}: {
  items: MediaItem[];
  ratingFormat: RatingFormat;
  privacy?: ProfilePrivacyOptions;
}) {
  const byStatus = useMemo(() => {
    const map: Record<Status, MediaItem[]> = { completed: [], in_progress: [], planned: [], dropped: [] };
    for (const item of items) map[item.status].push(item);
    return map;
  }, [items]);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-4 gap-6">
      {STATUSES.map((status) => (
        <section
          key={status.id}
          className="rounded-2xl ring-1 ring-neutral-800/80 bg-neutral-900/40 shadow-sm p-5 min-h-[240px]"
        >
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="text-sm font-medium text-neutral-200">{status.label}</div>
            <div className="text-xs text-neutral-500">{byStatus[status.id].length}</div>
          </div>

          <div className="space-y-3">
            {byStatus[status.id].map((item) => (
              <FriendReadOnlyCard key={item.id} item={item} ratingFormat={ratingFormat} privacy={privacy} />
            ))}
            {!byStatus[status.id].length ? (
              <div className="text-xs text-neutral-600 text-center py-8">No visible items</div>
            ) : null}
          </div>
        </section>
      ))}
    </div>
  );
}

function FriendReadOnlyCard({
  poster=false,
  item,
  ratingFormat,
  privacy = profilePrivacyFromSettings(),
}: {
  poster?:boolean;item: MediaItem;
  ratingFormat: RatingFormat;
  privacy?: ProfilePrivacyOptions;
}) {
  const [showDetail, setShowDetail] = React.useState(false);
  const displayPoster = item.posterOverrideUrl || item.posterUrl;
  const visibleNote = privacy.showNotes ? item.notes : undefined;
  const hasLongNote = !!visibleNote && visibleNote.length > 120;

  return (
    <>
      {showDetail ? (
        <MediaItemDetailModal
          item={item}
          ratingFormat={ratingFormat}
          privacy={privacy}
          onClose={() => setShowDetail(false)}
        />
      ) : null}

      {poster?<button className="stack-poster-card text-left overflow-hidden" onClick={()=>setShowDetail(true)}>
        <span className="block w-full aspect-[2/3] bg-neutral-900">{displayPoster&&<Image unoptimized width={342} height={513} loading="lazy" decoding="async" src={displayPoster} alt="" className="w-full h-full object-cover"/>}</span>
        <span className="p-3 break-words">{item.title}<small className="block text-neutral-400">{TYPE_LABEL[item.type]} · {item.status.replace("_"," ")}{privacy.showRatings&&item.rating!=null?" · "+formatRatingValue(item.rating,ratingFormat):""}</small></span>
      </button>:(      <div className="rounded-2xl bg-neutral-950/74 border border-neutral-800 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-neutral-950 border-b border-neutral-800">
          <div className="text-xs text-neutral-500 capitalize">{item.status.replace("_", " ")}</div>
          <div className="text-xs text-neutral-400">{TYPE_LABEL[item.type]}</div>
        </div>

        <div className="p-4 flex gap-4">
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setShowDetail(true)}
              className="w-16 h-20 rounded-xl overflow-hidden bg-neutral-900 border border-neutral-800 block"
            >
              {displayPoster ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img loading="lazy" decoding="async" src={displayPoster} alt={item.title} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full grid place-items-center text-[10px] text-neutral-600">—</div>
              )}
            </button>
          </div>

          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setShowDetail(true)}
              className="font-semibold text-base text-neutral-200 truncate text-left hover:text-neutral-50 max-w-full"
            >
              {item.title}
            </button>
            <div className="text-[11px] text-neutral-500 mt-1">
              {item.type === "game" ? "Hours" : "Progress"}: {readOnlyProgressLabel(item)}
            </div>
            {privacy.showRatings ? (
              <div className="text-[11px] text-neutral-500 mt-1">Score: {formatRatingValue(item.rating, ratingFormat)}</div>
            ) : null}
            {visibleNote ? (
              <div className="mt-1">
                <div className="text-[11px] text-neutral-400 line-clamp-3 whitespace-pre-wrap">{visibleNote}</div>
                {hasLongNote ? (
                  <button
                    type="button"
                    onClick={() => setShowDetail(true)}
                    className="mt-1 text-[11px] px-2 py-1 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 text-neutral-200"
                  >
                    Read full note
                  </button>
                ) : null}
              </div>
            ) : null}
            {privacy.showTags && item.tags?.length ? (
              <div className="text-[11px] text-neutral-500 mt-1 line-clamp-1">{displayTags(item.tags).join(" • ")}</div>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
              {item.favorite ? (
                <span className="px-2 py-1 rounded-lg bg-amber-400/10 border border-amber-400/20 text-neutral-200">Favorite</span>
              ) : null}
            </div>
          </div>
        </div>
      </div>
)}
    </>
  );
}

function FriendReadOnlyRow({
  item,
  ratingFormat,
  privacy = profilePrivacyFromSettings(),
}: {
  item: MediaItem;
  ratingFormat: RatingFormat;
  privacy?: ProfilePrivacyOptions;
}) {
  const [showFullNote, setShowFullNote] = React.useState(false);
  const [showDetail, setShowDetail] = React.useState(false);
  const displayPoster = item.posterOverrideUrl || item.posterUrl;
  const visibleNote = privacy.showNotes ? item.notes : undefined;
  const hasLongNote = !!visibleNote && visibleNote.length > 120;

  return (
    <>
      {showDetail ? (
        <MediaItemDetailModal
          item={item}
          ratingFormat={ratingFormat}
          privacy={privacy}
          onClose={() => setShowDetail(false)}
        />
      ) : null}

      {showFullNote ? (
        <StackDialog label={`Full note: ${item.title}`} onClose={() => setShowFullNote(false)}>
          <div className="stack-dialog-panel w-full max-w-2xl rounded-2xl bg-neutral-950 border border-neutral-800 shadow-2xl">
            <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b border-neutral-800">
              <div className="text-sm text-neutral-200 font-medium truncate">{item.title}</div>
              <button
                type="button"
                onClick={() => setShowFullNote(false)}
                className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
              >
                Close
              </button>
            </div>
            <div className="stack-dialog-body p-4">
              <div className="text-xs text-neutral-500 mb-2">Full note</div>
              <div className="text-sm text-neutral-200 whitespace-pre-wrap leading-relaxed">{visibleNote || "—"}</div>
            </div>
          </div>
        </StackDialog>
      ) : null}

      <div className="stack-mobile-item-card rounded-2xl bg-neutral-950/72 ring-1 ring-neutral-800/80 overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-[72px_minmax(0,1fr)_minmax(72px,12%)_minmax(72px,12%)_minmax(120px,18%)] gap-3 p-3 items-center">
          <button
            type="button"
            onClick={() => setShowDetail(true)}
            className="w-[72px] h-[96px] rounded-xl overflow-hidden bg-neutral-950 border border-neutral-800 block"
          >
            {displayPoster ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img loading="lazy" decoding="async" src={displayPoster} alt={item.title} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full grid place-items-center text-[10px] text-neutral-600">No cover</div>
            )}
          </button>

          <div className="min-w-0">
            <button type="button" onClick={() => setShowDetail(true)} className="font-semibold truncate text-left hover:text-neutral-50 max-w-full">
              {item.title}
            </button>
            <div className="text-xs text-neutral-400 mt-1 flex flex-wrap items-center gap-2">
              <span className="capitalize">{item.status.replace("_", " ")}</span>
              {item.dateFinished || item.importYearMonth ? (
                <>
                  <span className="text-neutral-600">•</span>
                  <span className="text-neutral-500">{finishDateDisplayLabel(item)}</span>
                </>
              ) : null}
              {(Number(item.rewatchCount ?? 0) || 0) > 0 ? (
                <>
                  <span className="text-neutral-600">•</span>
                  <span className="text-neutral-300">{terms(item.type).again} x{Number(item.rewatchCount ?? 0) || 0}</span>
                </>
              ) : null}
            </div>

            {visibleNote ? (
              <div className="mt-2">
                <div className="text-xs text-neutral-300 line-clamp-2">{visibleNote}</div>
                {hasLongNote ? (
                  <button
                    type="button"
                    onClick={() => setShowFullNote(true)}
                    className="mt-1 text-[11px] px-2 py-1 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 text-neutral-200"
                  >
                    Read full note
                  </button>
                ) : null}
              </div>
            ) : null}

            {privacy.showTags && item.tags?.length ? (
              <div className="text-[11px] text-neutral-500 mt-1 truncate">{displayTags(item.tags).join(" • ")}</div>
            ) : null}

            <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
              {item.favorite ? (
                <span className="px-2 py-1 rounded-lg bg-amber-400/10 border border-amber-400/20 text-neutral-200">Favorite</span>
              ) : null}
            </div>
          </div>

          <div className="text-center text-sm text-neutral-300 tabular-nums">
            {privacy.showRatings ? formatRatingValue(item.rating, ratingFormat) : "Hidden"}
          </div>
          <div className="text-center text-sm text-neutral-300">{TYPE_LABEL[item.type]}</div>
          <div className="text-center text-sm text-neutral-200 tabular-nums whitespace-nowrap">{readOnlyProgressLabel(item)}</div>
        </div>
      </div>
    </>
  );
}


function LibraryImportPanel({
  pasteText,
  defaultYear,
  candidates,
  duplicateIds,
  status,
  matching,
  malArtworkRepairing,
  repairableMalArtworkCount,
  secureReady,
  onPasteTextChange,
  onDefaultYearChange,
  onParsePaste,
  onMalFiles,
  onRepairMalArtwork,
  onLetterboxdFiles,
  onUpdateCandidate,
  onMatchMetadata,
  onImportSelected,
  pendingBackup,
  onExportBackup,
  onBackupFile,
  onRestoreBackup,
  onClearBackup,
  onClear,
}: {
  pasteText: string;
  defaultYear: number;
  candidates: StackImportCandidate[];
  duplicateIds: Set<string>;
  status: string;
  matching: boolean;
  malArtworkRepairing: boolean;
  repairableMalArtworkCount: number;
  secureReady: boolean;
  onPasteTextChange: (value: string) => void;
  onDefaultYearChange: (value: number) => void;
  onParsePaste: () => void | Promise<void>;
  onMalFiles: (files: File[]) => void | Promise<void>;
  onRepairMalArtwork: () => void | Promise<void>;
  onLetterboxdFiles: (files: File[]) => void | Promise<void>;
  onUpdateCandidate: (id: string, patch: Partial<StackImportCandidate>) => void;
  onMatchMetadata: () => void | Promise<void>;
  onImportSelected: () => void;
  pendingBackup: PendingStackBackup | null;
  onExportBackup: () => void;
  onBackupFile: (file: File | null) => void | Promise<void>;
  onRestoreBackup: () => void;
  onClearBackup: () => void;
  onClear: () => void;
}) {
  const selectedNew = candidates.filter(
    (candidate) => candidate.selected && !duplicateIds.has(candidate.id)
  ).length;
  const duplicateCount = candidates.filter((candidate) => duplicateIds.has(candidate.id)).length;
  const matchedCount = candidates.filter(
    (candidate) => typeof candidate.matchConfidence === "number" && candidate.matchConfidence > 0
  ).length;
  const visibleCandidates = candidates.slice(0, 400);

  const setAllNew = (selected: boolean) => {
    candidates.forEach((candidate) => {
      if (!duplicateIds.has(candidate.id)) onUpdateCandidate(candidate.id, { selected });
    });
  };

  return (
    <div className="space-y-4">
      <Panel
        title="Import library"
        right={
          <span className="text-xs text-neutral-500">
            Preview first • additive-only
          </span>
        }
      >
        <div className="rounded-2xl border border-emerald-400/15 bg-emerald-400/[0.05] px-4 py-3 text-xs text-neutral-300">
          Imports do not replace your library. Existing matches are skipped by default, and nothing is added until you review the preview and press Import selected.
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mt-4">
          <div className="rounded-2xl bg-neutral-950/72 border border-white/10 p-4 space-y-3">
            <div>
              <div className="text-sm font-medium text-neutral-100">Smart Paste</div>
              <div className="text-[11px] text-neutral-500 mt-1">
                Paste month/category lists like your January–December tracker. Stack will use the first day of each detected month, so January 2025 becomes January 1, 2025.
              </div>
            </div>

            <label className="block">
              <div className="text-xs text-neutral-400 mb-1">Year for pasted month entries</div>
              <input
                type="number" inputMode="numeric"
                min="1900"
                max="2200"
                value={defaultYear}
                onChange={(e) => onDefaultYearChange(Number(e.target.value) || new Date().getFullYear())}
                className="w-full h-[42px] rounded-xl bg-neutral-950 border border-neutral-800 px-3 text-sm outline-none focus:border-neutral-500"
              />
            </label>

            <textarea
              value={pasteText}
              onChange={(e) => onPasteTextChange(e.target.value)}
              placeholder={'January\nMovies\nWhiplash (9/10)\n\nTV Shows/Anime\nSolo Leveling Season 1 (7/10)'}
              rows={8}
              className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-sm outline-none focus:border-neutral-500 resize-y"
            />

            <button
              type="button"
              onClick={() => void onParsePaste()}
              className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/10 hover:bg-white/15 text-sm"
            >
              Parse pasted list
            </button>
          </div>

          <div className="rounded-2xl bg-neutral-950/72 border border-white/10 p-4 space-y-3">
            <div>
              <div className="text-sm font-medium text-neutral-100">MyAnimeList</div>
              <div className="text-[11px] text-neutral-500 mt-1">
              </div>
            </div>

            <label className="block rounded-xl border border-dashed border-white/15 bg-white/[0.025] p-4 hover:bg-white/[0.045] cursor-pointer">
              <div className="text-sm text-neutral-200">Choose MAL export file(s)</div>
              <div className="text-[11px] text-neutral-500 mt-1">You can select both anime and manga exports.</div>
              <input
                type="file"
                accept=".xml,.gz,.xml.gz,application/xml,application/gzip"
                multiple
                className="mt-3 block w-full text-xs text-neutral-500 file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-neutral-200"
                onChange={(e) => {
                  const files = Array.from(e.currentTarget.files ?? []) as File[];
                  void onMalFiles(files);
                  e.currentTarget.value = "";
                }}
              />
            </label>

            <button
              type="button"
              disabled={!secureReady || malArtworkRepairing || repairableMalArtworkCount === 0}
              onClick={() => void onRepairMalArtwork()}
              className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-40 text-xs"
            >
              {malArtworkRepairing
                ? "Repairing MAL covers…"
                : repairableMalArtworkCount
                ? `Repair ${repairableMalArtworkCount} missing MAL cover${repairableMalArtworkCount === 1 ? "" : "s"}`
                : "No missing MAL covers"}
            </button>

            <div className="text-[11px] text-neutral-600">
            </div>
          </div>

          <div className="rounded-2xl bg-neutral-950/72 border border-white/10 p-4 space-y-3">
            <div>
              <div className="text-sm font-medium text-neutral-100">Letterboxd</div>
              <div className="text-[11px] text-neutral-500 mt-1">
              </div>
            </div>

            <label className="block rounded-xl border border-dashed border-white/15 bg-white/[0.025] p-4 hover:bg-white/[0.045] cursor-pointer">
              <div className="text-sm text-neutral-200">Choose Letterboxd export</div>
              <div className="text-[11px] text-neutral-500 mt-1">ZIP and multiple CSV selection are supported.</div>
              <input
                type="file"
                accept=".zip,.csv,application/zip,text/csv"
                multiple
                className="mt-3 block w-full text-xs text-neutral-500 file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-neutral-200"
                onChange={(e) => {
                  const files = Array.from(e.currentTarget.files ?? []) as File[];
                  void onLetterboxdFiles(files);
                  e.currentTarget.value = "";
                }}
              />
            </label>

            <div className="text-[11px] text-neutral-600">
            </div>
          </div>
        </div>
      </Panel>

      <Panel
        title="Stack backup"
        right={<span className="text-xs text-neutral-500">Lossless account-payload backup</span>}
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-neutral-950/72 border border-white/10 p-4 space-y-3">
            <div>
              <div className="text-sm font-medium text-neutral-100">Export Stack JSON</div>
              <div className="text-[11px] text-neutral-500 mt-1">
                JSON file
              </div>
            </div>
            <button
              type="button"
              disabled={!secureReady}
              onClick={onExportBackup}
              className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/10 hover:bg-white/15 disabled:opacity-40 text-sm"
            >
              Export full Stack backup (.json)
            </button>
            <div className="text-[10px] text-neutral-600">
              Authentication secrets and accepted friend relationships are intentionally not exported.
            </div>
          </div>

          <div className="rounded-2xl bg-neutral-950/72 border border-white/10 p-4 space-y-3">
            <div>
              <div className="text-sm font-medium text-neutral-100">Restore Stack JSON</div>
              <div className="text-[11px] text-neutral-500 mt-1">
                Loads JSON File into the website
              </div>
            </div>
            <label className="block rounded-xl border border-dashed border-white/15 bg-white/[0.025] p-3 hover:bg-white/[0.045] cursor-pointer">
              <div className="text-xs text-neutral-300">Choose Stack backup JSON</div>
              <input
                type="file"
                accept=".json,application/json"
                className="mt-2 block w-full text-xs text-neutral-500 file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-neutral-200"
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0] ?? null;
                  void onBackupFile(file);
                  e.currentTarget.value = "";
                }}
              />
            </label>

            {pendingBackup ? (
              <div className="rounded-xl border border-white/10 bg-white/[0.035] p-3 text-xs text-neutral-300 space-y-1">
                <div className="font-medium text-neutral-200">{pendingBackup.fileName}</div>
                <div>{pendingBackup.backup.data.items.length} library entries</div>
                <div className="text-neutral-500">Source: {pendingBackup.backup.sourceEmail || pendingBackup.backup.sourceUserId}</div>
                <div className="text-neutral-500">Exported: {pendingBackup.backup.exportedAt ? new Date(pendingBackup.backup.exportedAt).toLocaleString() : "Unknown"}</div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    disabled={!secureReady}
                    onClick={onRestoreBackup}
                    className="px-3 py-2 rounded-xl stack-bad border disabled:opacity-40 text-xs"
                  >
                    Restore backup
                  </button>
                  <button
                    type="button"
                    onClick={onClearBackup}
                    className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-xs"
                  >
                    Clear backup preview
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </Panel>

      <Panel
        title="Import preview"
        right={
          <span className="text-xs text-neutral-500">
            {candidates.length} parsed • {selectedNew} selected • {duplicateCount} already in Stack
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!candidates.length || matching}
            onClick={() => void onMatchMetadata()}
            className="px-3 py-2 rounded-xl bg-white/10 border border-white/10 hover:bg-white/15 disabled:opacity-40 text-xs"
          >
            {matching ? "Matching…" : "Retry posters & metadata"}
          </button>
          <button
            type="button"
            disabled={!candidates.length}
            onClick={() => setAllNew(true)}
            className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-40 text-xs"
          >
            Select all new
          </button>
          <button
            type="button"
            disabled={!candidates.length}
            onClick={() => setAllNew(false)}
            className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-40 text-xs"
          >
            Deselect all
          </button>
          <button
            type="button"
            disabled={!candidates.length}
            onClick={onClear}
            className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-40 text-xs"
          >
            Clear preview
          </button>

          <div className="ml-auto text-[11px] text-neutral-500">
            {matchedCount ? `${matchedCount} metadata matches` : "Posters & metadata match automatically"}
          </div>
        </div>

        {status ? (
          <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2 text-xs text-neutral-300">
            {status}
          </div>
        ) : null}

        {candidates.length ? (
          <div className="mt-4 max-h-[620px] overflow-auto rounded-2xl border border-white/10 divide-y divide-white/10">
            {visibleCandidates.map((candidate) => {
              const duplicate = duplicateIds.has(candidate.id);
              const confidence = typeof candidate.matchConfidence === "number"
                ? Math.round(candidate.matchConfidence * 100)
                : null;

              return (
                <div key={candidate.id} className="p-3 sm:p-4 bg-neutral-950/55">
                  <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 items-start">
                    <input
                      type="checkbox"
                      checked={!duplicate && candidate.selected}
                      disabled={duplicate}
                      onChange={(e) => onUpdateCandidate(candidate.id, { selected: e.target.checked })}
                      className="mt-2 h-4 w-4 accent-emerald-500"
                      aria-label={`Select ${candidate.title}`}
                    />

                    <div className="min-w-0 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <input
                            value={candidate.title}
                            onChange={(e) => onUpdateCandidate(candidate.id, { title: e.target.value })}
                            className="w-full bg-transparent text-sm font-medium text-neutral-100 outline-none border-b border-transparent focus:border-white/15 pb-1"
                          />
                          <div className="flex flex-wrap gap-1.5 mt-1.5 text-[10px]">
                            <span className="px-2 py-1 rounded-md bg-white/5 border border-white/10 text-neutral-400">
                              {candidate.sourceLabel}
                            </span>
                            {candidate.matchLabel ? (
                              <span className="px-2 py-1 rounded-md bg-white/5 border border-white/10 text-neutral-400">
                                {candidate.matchLabel}{confidence !== null ? ` • ${confidence}%` : ""}
                              </span>
                            ) : null}
                            {duplicate ? (
                              <span className="px-2 py-1 rounded-md bg-amber-400/10 border border-amber-400/20 text-amber-200">
                                Already in Stack — skipped
                              </span>
                            ) : null}
                          </div>
                        </div>

                        {candidate.posterUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={candidate.posterUrl}
                            alt=""
                            className="w-10 h-14 rounded-lg object-cover border border-white/10 shrink-0"
                          />
                        ) : null}
                      </div>

                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                        <Select
                          label="Type"
                          value={candidate.type}
                          onChange={(value) =>
                            onUpdateCandidate(candidate.id, {
                              type: value as MediaType,
                              typeHint: "exact",
                              matchConfidence: undefined,
                              matchLabel: undefined,
                            })
                          }
                          options={[
                            { value: "movie", label: "Movie" },
                            { value: "tv", label: "TV" },
                            { value: "anime", label: "Anime" },
                            { value: "manga", label: "Manga" },
                            { value: "book", label: "Book" },
                            { value: "game", label: "Game" },
                          ]}
                        />
                        <Select
                          label="Status"
                          value={candidate.status}
                          onChange={(value) => onUpdateCandidate(candidate.id, { status: value as Status })}
                          options={STATUSES.map((entry) => ({ value: entry.id, label: entry.label }))}
                        />
                        <label className="block">
                          <div className="text-xs text-neutral-400 mb-1">Rating</div>
                          <input
                            inputMode="decimal"
                            value={typeof candidate.rating === "number" ? String(candidate.rating) : ""}
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              if (!raw) {
                                onUpdateCandidate(candidate.id, { rating: undefined });
                                return;
                              }
                              const n = Number(raw);
                              if (Number.isFinite(n)) onUpdateCandidate(candidate.id, { rating: Math.max(0, Math.min(10, n)) });
                            }}
                            className="w-full h-[42px] rounded-xl bg-neutral-950 border border-neutral-800 px-3 text-sm outline-none focus:border-neutral-500"
                            placeholder="0–10"
                          />
                        </label>
                        <label className="block">
                          <div className="text-xs text-neutral-400 mb-1">
                            Finished date
                            {candidate.importYearMonth && !candidate.dateFinished ? (
                              <span className="text-neutral-600"> • {importYearMonthLabel(candidate.importYearMonth)}</span>
                            ) : null}
                          </div>
                          <input
                            type="date"
                            value={candidate.dateFinished ?? ""}
                            onChange={(e) => onUpdateCandidate(candidate.id, { dateFinished: e.target.value || undefined })}
                            className="w-full h-[42px] rounded-xl bg-neutral-950 border border-neutral-800 px-3 text-sm outline-none focus:border-neutral-500"
                            title={candidate.importYearMonth && !candidate.dateFinished ? "Exact day optional — the imported month/year will still be preserved." : "Finished date"}
                          />
                          {candidate.importYearMonth && !candidate.dateFinished ? (
                            <div className="text-[10px] text-neutral-600 mt-1">
                              Exact day unknown; Stack will count this in {importYearMonthLabel(candidate.importYearMonth)}.
                            </div>
                          ) : null}
                        </label>
                      </div>

                      {candidate.notes ? (
                        <div className="text-[11px] text-neutral-500 whitespace-pre-wrap line-clamp-3">{candidate.notes}</div>
                      ) : null}

                      {candidate.warnings?.length ? (
                        <div className="text-[11px] text-amber-200/75">
                          {candidate.warnings.join(" • ")}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-4 rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center text-sm text-neutral-500">
            Nothing is queued yet. Paste a list or choose an export file above.
          </div>
        )}

        {candidates.length > visibleCandidates.length ? (
          <div className="text-[11px] text-neutral-500 mt-2">
            Showing the first {visibleCandidates.length} preview rows for performance. All {candidates.length} parsed rows remain in the import queue.
          </div>
        ) : null}

        <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <button
            type="button"
            disabled={!secureReady || selectedNew === 0 || matching}
            onClick={onImportSelected}
            className="px-4 py-2.5 rounded-xl stack-good border disabled:opacity-40 text-sm font-medium"
          >
            Import {selectedNew || "selected"} new {selectedNew === 1 ? "entry" : "entries"}
          </button>
          <div className="text-[11px] text-neutral-500">
            {secureReady
              ? "Secure account verification is complete. Import will merge into this user's existing library."
              : "Import is locked until this exact Stack account finishes secure cloud verification."}
          </div>
        </div>
      </Panel>
    </div>
  );
}

function OwnerAdminDashboard({
  overview,
  status,
  members,
  selectedMember,
  onSelectMember,
  onRefresh,
  ratingFormat,
}: {
  overview: AdminOverviewResponse | null;
  status: string;
  members: AdminMemberOverview[];
  selectedMember: AdminMemberOverview | null;
  onSelectMember: (id: string) => void;
  onRefresh: () => void | Promise<void>;
  ratingFormat: RatingFormat;
}) {
  const memberLabel = (member: AdminMemberOverview) => {
    const normalized = normalizeSettings(member.settings);
    return (
      normalized.displayName?.trim() ||
      member.profileDisplayName?.trim() ||
      normalized.usernameTag?.trim() ||
      member.username?.trim() ||
      member.email?.trim() ||
      member.id
    );
  };

  const selectedSettings = selectedMember ? normalizeSettings(selectedMember.settings) : null;
  const selectedStats = selectedMember ? computeVisibleProfileStats(selectedMember.items) : null;
  const selectedPrivateCount = selectedMember?.items.filter((item) => item.isPrivate).length ?? 0;
  const selectedRecentItems = selectedMember
    ? sortMediaItems(selectedMember.items, "updated")
    : [];

  return (
    <div className="space-y-4">
      <Panel
        title="Owner monitoring"
        right={
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10"
          >
            Refresh
          </button>
        }
      >
        <div className="rounded-2xl border border-amber-400/20 bg-amber-400/[0.06] px-4 py-3 text-xs text-amber-50/80">
          Read-only owner view. It can show private member content for moderation and troubleshooting, but it never exposes passwords, session tokens, or Supabase service-role credentials to the browser.
        </div>

        <div className="text-[11px] text-neutral-500 mt-3">{status || "Ready."}</div>

        {overview ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 mt-4">
            <MiniStat label="Members" value={String(overview.summary.members)} />
            <MiniStat label="Media" value={String(overview.summary.mediaItems)} />
            <MiniStat label="Public" value={String(overview.summary.publicItems)} />
            <MiniStat label="Private" value={String(overview.summary.privateItems)} />
            <MiniStat label="Completed" value={String(overview.summary.completedItems)} />
            <MiniStat label="Pending requests" value={String(overview.summary.pendingFriendRequests)} />
            <MiniStat label="Feedback" value={String(overview.summary.feedbackItems)} />
          </div>
        ) : null}
      </Panel>

      <div className="stack-admin-grid">
        <Panel title="All members" right={<span className="text-xs text-neutral-500">{members.length}</span>}>
          <div className="text-xs text-neutral-500 mb-3">
            Every Stack member is listed here automatically. Select anyone to view their account and library details.
          </div>

          <div className="space-y-2 max-h-[68vh] overflow-y-auto pr-1">
            {members.length ? (
              members.map((member) => {
                const label = memberLabel(member);
                const active = selectedMember?.id === member.id;
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => onSelectMember(member.id)}
                    className={[
                      "w-full text-left rounded-2xl border px-3 py-3 transition",
                      active
                        ? "bg-white/15 border-white/25"
                        : "bg-neutral-950/70 border-white/10 hover:bg-white/5",
                    ].join(" ")}
                  >
                    <div className="text-sm font-medium text-neutral-100 truncate">{label}</div>
                    <div className="text-[11px] text-neutral-500 mt-1 truncate">
                      {member.email || member.username || member.id}
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-2 text-[10px] text-neutral-500">
                      <span>{member.items.length} media</span>
                      <span>•</span>
                      <span>{member.friendCount} friends</span>
                      <span>•</span>
                      <span>{member.feedback.length} feedback</span>
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="text-sm text-neutral-500 py-8 text-center">No members are available yet.</div>
            )}
          </div>
        </Panel>

        <div className="space-y-4 min-w-0">
          {selectedMember && selectedSettings && selectedStats ? (
            <>
              <Panel title={memberLabel(selectedMember)} right={<span className="text-xs text-neutral-500">Read only</span>}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <AdminField label="User ID" value={selectedMember.id} mono />
                  <AdminField label="Email" value={selectedMember.email || "—"} />
                  <AdminField label="Username" value={selectedMember.username ? `@${selectedMember.username}` : "—"} />
                  <AdminField label="Profile name" value={selectedMember.profileDisplayName || "—"} />
                  <AdminField label="Created" value={selectedMember.createdAt ? new Date(selectedMember.createdAt).toLocaleString() : "—"} />
                  <AdminField label="Last sign-in" value={selectedMember.lastSignInAt ? new Date(selectedMember.lastSignInAt).toLocaleString() : "—"} />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
                  <MiniStat label="Media" value={String(selectedMember.items.length)} />
                  <MiniStat label="Private" value={String(selectedPrivateCount)} />
                  <MiniStat label="Friends" value={String(selectedMember.friendCount)} />
                  <MiniStat label="Feedback" value={String(selectedMember.feedback.length)} />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
                  <MiniStat label="Completed" value={String(selectedStats.completed)} />
                  <MiniStat label="Active" value={String(selectedStats.inProgress)} />
                  <MiniStat label="Planned" value={String(selectedStats.planned)} />
                  <MiniStat label="Dropped" value={String(selectedStats.dropped)} />
                </div>
              </Panel>

              <Panel title="Member settings">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <AdminField label="Display name" value={selectedSettings.displayName || "—"} />
                  <AdminField label="Custom tag" value={selectedSettings.usernameTag || "—"} />
                  <AdminField label="Theme" value={selectedSettings.colorTheme || "midnight"} />
                  <AdminField label="Library style" value={selectedSettings.libraryStyle || "detailed"} />
                  <AdminField label="Default view" value={selectedSettings.defaultBoardView || "board"} />
                  <AdminField label="Rating format" value={selectedSettings.ratingFormat || "ten"} />
                </div>
                <div className="mt-3 rounded-2xl bg-neutral-950/70 border border-white/10 px-3 py-3">
                  <div className="text-[11px] text-neutral-500 mb-1">Profile bio</div>
                  <div className="text-sm text-neutral-300 whitespace-pre-wrap">{selectedSettings.profileBio?.trim() || "—"}</div>
                </div>
              </Panel>

              <Panel title="Member library" right={<span className="text-xs text-neutral-500">Private items included for owner monitoring</span>}>
                <div className="space-y-2 max-h-[72vh] overflow-y-auto pr-1">
                  {selectedRecentItems.length ? (
                    selectedRecentItems.map((item) => (
                      <div key={item.id} className="rounded-2xl bg-neutral-950/70 border border-white/10 px-3 py-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium text-neutral-100 truncate">{item.title}</div>
                            <div className="text-[11px] text-neutral-500 mt-1">
                              {TYPE_LABEL[item.type]} • {item.status.replace("_", " ")} • {formatRatingValue(item.rating, ratingFormat)}
                            </div>
                            {item.tags?.length ? (
                              <div className="text-[11px] text-neutral-500 mt-1 line-clamp-1">{displayTags(item.tags).join(" • ")}</div>
                            ) : null}
                            {item.notes ? (
                              <div className="text-xs text-neutral-400 mt-2 line-clamp-3 whitespace-pre-wrap">{item.notes}</div>
                            ) : null}
                          </div>
                          <span
                            className={[
                              "shrink-0 px-2 py-1 rounded-lg border text-[10px]",
                              item.isPrivate
                                ? "bg-sky-400/10 border-sky-400/20 text-sky-100/80"
                                : "bg-emerald-400/10 border-emerald-400/20 text-emerald-100/80",
                            ].join(" ")}
                          >
                            {item.isPrivate ? "Private" : "Public"}
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-sm text-neutral-500">This member has no media items.</div>
                  )}
                </div>
              </Panel>

              <Panel title="Member feedback">
                <div className="space-y-2">
                  {selectedMember.feedback.length ? (
                    selectedMember.feedback
                      .slice()
                      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                      .map((entry) => (
                        <div key={entry.id} className="rounded-2xl bg-neutral-950/70 border border-white/10 px-3 py-3">
                          <div className="text-[11px] text-neutral-500">
                            {entry.type === "problem" ? "Problem" : "Suggestion"} • {(entry.status ?? "new").toUpperCase()} • {new Date(entry.createdAt).toLocaleString()}
                          </div>
                          <div className="text-sm text-neutral-200 mt-2 whitespace-pre-wrap">{entry.message}</div>
                        </div>
                      ))
                  ) : (
                    <div className="text-sm text-neutral-500">No feedback from this member.</div>
                  )}
                </div>
              </Panel>
            </>
          ) : (
            <EmptyState title="Select a member" message="Choose a member on the left to inspect their Stack data." />
          )}
        </div>
      </div>
    </div>
  );
}


function LibraryLoadingSkeleton() {
  return (
    <div
      className="stack-surface rounded-3xl border border-white/10 p-4 sm:p-5"
      aria-label="Loading saved library layout"
      aria-busy="true"
    >
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <div className="h-3 w-28 rounded-full bg-white/10 animate-pulse" />
          <div className="h-2.5 w-44 rounded-full bg-white/5 animate-pulse mt-2" />
        </div>
        <div className="h-8 w-20 rounded-xl bg-white/5 animate-pulse" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {Array.from({ length: 5 }).map((_, index) => (
          <div
            key={index}
            className="aspect-[2/3] rounded-2xl bg-white/[0.045] border border-white/5 animate-pulse"
          />
        ))}
      </div>
    </div>
  );
}

function AdminField({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="rounded-xl bg-neutral-950/70 border border-white/10 px-3 py-2 min-w-0">
      <div className="text-[10px] uppercase tracking-wide text-neutral-600">{label}</div>
      <div className={["text-xs text-neutral-200 mt-1 break-words", mono ? "font-mono" : ""].join(" ")}>{value}</div>
    </div>
  );
}

/* ================= SMALL UI COMPONENTS ================= */

function Panel({
  title,
  right,
  className,
  children,
}: {
  title: string;
  right?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={[
        "stack-surface p-4 sm:p-5 rounded-3xl border border-white/10 backdrop-blur-xl mx-auto w-full",
        className || "",
      ].join(" ")}
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4 text-left">
        <div className="text-sm font-medium text-neutral-200">{title}</div>
        {right ? <div className="shrink-0">{right}</div> : null}
      </div>
      {children}
    </div>
  );
}

function EmptyState({ title, message }: { title: string; message: string }) {
  return (
    <div className="rounded-3xl bg-neutral-950/55 border border-white/10 px-5 py-8 text-center shadow-sm">
      <div className="text-sm font-medium text-neutral-200">{title}</div>
      <div className="text-xs text-neutral-500 mt-2 max-w-md mx-auto">{message}</div>
    </div>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-center">
      <div className="text-[11px] text-neutral-500">{label}</div>
      <div className="text-sm text-neutral-200 mt-1 truncate">{value}</div>
      {sub ? <div className="text-[11px] text-neutral-600 mt-1">{sub}</div> : null}
    </div>
  );
}

function StatCard({ title, value, sub }: { title: string; value: string; sub?: string }) {
  return (
    <div className="bg-neutral-950/72 p-4 rounded-2xl ring-1 ring-neutral-800/80 shadow-sm text-center">
      <div className="text-xs text-neutral-400">{title}</div>
      <div className="text-2xl font-semibold tracking-tight mt-1">{value}</div>
      {sub ? <div className="text-[11px] text-neutral-500 mt-1">{sub}</div> : null}
    </div>
  );
}

function BarRow({ label, value, total }: { label: string; value: number; total: number }) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <div className="text-neutral-300">{label}</div>
        <div className="text-neutral-400 tabular-nums">
          {value} <span className="text-neutral-600">({pct}%)</span>
        </div>
      </div>
      <div className="h-2 rounded-full bg-white/5 border border-white/10 overflow-hidden">
        <div className="h-full bg-white/15" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function PieChartSimple({ data }: { data: Array<{ label: string; value: number }> }) {
  const total = Math.max(1, data.reduce((a, b) => a + (b.value || 0), 0));
  let acc = 0;

  const r = 38;
  const cx = 45;
  const cy = 45;

  const COLORS = PIE_COLORS;

  const slices = data.map((d, idx) => {
    const v = Math.max(0, d.value || 0);
    const start = (acc / total) * Math.PI * 2;
    acc += v;
    const end = (acc / total) * Math.PI * 2;

    const x1 = cx + r * Math.cos(start);
    const y1 = cy + r * Math.sin(start);
    const x2 = cx + r * Math.cos(end);
    const y2 = cy + r * Math.sin(end);

    const largeArc = end - start > Math.PI ? 1 : 0;

    const path = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
    const fill = COLORS[idx % COLORS.length];

    return <path key={d.label} d={path} fill={fill} fillOpacity={0.9} stroke="white" strokeOpacity={0.08} />;
  });

  return (
    <div className="shrink-0 mx-auto sm:mx-0">
      <svg width={90} height={90} viewBox="0 0 90 90" className="block">
        <circle cx={cx} cy={cy} r={r} fill="transparent" stroke="white" strokeOpacity={0.08} />
        {slices}
      </svg>
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <label className="block">
      {label ? <div className="text-xs text-neutral-400 mb-1">{label}</div> : null}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full h-[42px] rounded-xl bg-neutral-950 border border-neutral-800 px-3 text-base sm:text-sm outline-none focus:border-neutral-500"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={[
        "w-full sm:w-auto px-3 py-2 rounded-xl border text-sm transition text-left",
        checked ? "bg-emerald-500/15 border-emerald-500/20" : "bg-white/5 border-white/10 hover:bg-white/10",
      ].join(" ")}
      aria-pressed={checked}
    >
      <span className="text-neutral-200">{label}</span>
      <span className="ml-2 text-xs text-neutral-500">{checked ? "On" : "Off"}</span>
    </button>
  );
}

function Text({
  min,label,
  value,
  onChange,
  helper,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  helper?: string;
  min?:string; type?: React.HTMLInputTypeAttribute;
}) {
  return (
    <label className="block">
      <div className="text-xs text-neutral-400 mb-1">{label}</div>
      <input
        type={type} min={min}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-base sm:text-sm outline-none focus:border-neutral-500"
      />
      {helper ? <div className="text-[11px] text-neutral-500 mt-1">{helper}</div> : null}
    </label>
  );
}

function TextArea({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <div className="text-xs text-neutral-400 mb-1">{label}</div>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={4}
        className="w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-base sm:text-sm outline-none focus:border-neutral-500 resize-none"
      />
    </label>
  );
}

function TextNumberInput({
  label,
  value,
  onChange,
  placeholder,
  pattern,
  helper,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  pattern: RegExp;
  helper?: string;
  disabled?: boolean;
}) {
  return (
    <label className="block">
      <div className="text-xs text-neutral-400 mb-1">{label}</div>
      <input
        inputMode={pattern.source.includes(".")?"decimal":"numeric"} value={value}
        onChange={(e) => {
          const v = e.target.value.replace(",",".");
          if (v === "" || pattern.test(v)) onChange(v);
        }}
        placeholder={placeholder}
        disabled={disabled}
        className={[
          "w-full rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-base sm:text-sm outline-none focus:border-neutral-500",
          disabled ? "opacity-50 cursor-not-allowed" : "",
        ].join(" ")}
      />
      {helper ? <div className="text-[11px] text-neutral-500 mt-1">{helper}</div> : null}
    </label>
  );
}

function TagEditor({
  autoTags,
  manualTags,
  onChangeManual,
  helper,
}: {
  autoTags: string[];
  manualTags: string[];
  onChangeManual: (tags: string[]) => void;
  helper?: string;
}) {
  const [text, setText] = useState("");

  const add = () => {
    const parts = text
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);

    if (!parts.length) return;

    const next = uniqTags([...(manualTags ?? []), ...parts]);
    onChangeManual(next);
    setText("");
  };

  const remove = (t: string) => {
    const next = (manualTags ?? []).filter((x) => x.toLowerCase() !== t.toLowerCase());
    onChangeManual(next);
  };

  return (
    <div className="space-y-2">
      <div className="text-xs text-neutral-400">Tags</div>

      <div className="flex flex-wrap gap-2">
        {(autoTags ?? []).map((t) => (
          <span
            key={`a:${t}`}
            className="px-3 py-1 rounded-xl bg-white/5 border border-white/10 text-xs text-neutral-200"
            title="Auto-filled"
          >
            {t}
          </span>
        ))}

        {(manualTags ?? []).map((t) => (
          <button
            key={`m:${t}`}
            type="button"
            onClick={() => remove(t)}
            className="px-3 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-neutral-200 hover:bg-emerald-500/15"
            title="Click to remove"
          >
            {t} <span className="text-neutral-400">×</span>
          </button>
        ))}

        {!autoTags?.length && !manualTags?.length ? <div className="text-xs text-neutral-600">No tags yet.</div> : null}
      </div>

      <div className="flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder="Add tags (comma separated)"
          className="flex-1 rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-sm outline-none focus:border-neutral-500"
        />
        <button
          type="button"
          onClick={add}
          className="px-3 py-2 rounded-xl bg-white/10 border border-white/10 hover:bg-white/15"
        >
          Add
        </button>
      </div>

      {helper ? <div className="text-[11px] text-neutral-500">{helper}</div> : null}
    </div>
  );
}
