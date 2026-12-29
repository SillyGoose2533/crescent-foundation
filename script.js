
"use strict";

/* =========================================================
   THE CRESCENT FOUNDATION
   Main application
   ========================================================= */

/* Supabase configuration */
const SUPABASE_URL = "https://igvhbhmuzlrcxcjuugpy.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_jG0iqS7LhdTl3cpwaaIgzA_t7PmyXnC";

const supabaseClient = window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
  : null;

/* Qur'an API configuration */
const API_BASE = "https://api.alquran.cloud/v1";
const AUDIO_BASE = "https://cdn.islamic.network/quran/audio";
const RECITER = "ar.alafasy";
const AUDIO_AYAH_QUALITY = 128;

const STORAGE = {
  bookmarks: "crescent_bookmarks_v1",
  activity: "crescent_activity_v1",
  goal: "crescent_daily_goal_v1"
};

const BISMILLAH = "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ";

const state = {
  surahs: [],
  selectedSurah: 1,
  arabicVerses: [],
  translatedVerses: [],
  currentAudio: null,
  currentAudioType: null,
  currentAyahIndex: -1,
  currentSurahAudio: 1,
  currentTranslation: "en.sahih",
  audio: new Audio(),
  bookmarks: [],
  user: null,
  authMode: "login",
  repeatAyah: false,
  arabicFontSize: 35,
  dailyAyah: null,
  isLoadingSurah: false
};

/* =========================================================
   HELPERS
   ========================================================= */

const $ = (id) => document.getElementById(id);

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function todayKey() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getLocalJSON(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function setLocalJSON(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function totalAyahsBeforeSurah(surahNumber) {
  return state.surahs
    .filter(surah => surah.number < surahNumber)
    .reduce((total, surah) => total + surah.numberOfAyahs, 0);
}

function globalAyahNumber(surahNumber, ayahNumber) {
  return totalAyahsBeforeSurah(surahNumber) + ayahNumber;
}

async function fetchJSON(url) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Request failed (${response.status})`);
  }

  const result = await response.json();

  if (result.code && result.code !== 200) {
    throw new Error(result.status || "The Qur'an service returned an error.");
  }

  return result.data;
}

/* =========================================================
   ARABIC TEXT AND BISMILLAH
   ========================================================= */

function normalizeArabic(text) {
  return String(text)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ـ/g, "")
    .replace(/[ٱأإآ]/g, "ا")
    .replace(/[^\u0621-\u064A]/g, "");
}

function removeLeadingBismillah(text) {
  const target = normalizeArabic(BISMILLAH);
  const characters = Array.from(String(text));
  let normalized = "";
  const offsets = [];
  let rawOffset = 0;

  for (const character of characters) {
    rawOffset += character.length;
    const cleaned = normalizeArabic(character);

    normalized += cleaned;

    for (const letter of cleaned) {
      offsets.push(rawOffset);
    }
  }

  if (!normalized.startsWith(target)) {
    return text;
  }

  const cutPosition = offsets[target.length - 1];

  if (cutPosition === undefined) {
    return text;
  }

  let remaining = String(text).slice(cutPosition);

  remaining = remaining.replace(
    /^[\s\u0640\u064B-\u065F\u0670\u06D6-\u06ED۞۝]+/u,
    ""
  );

  return remaining.trim() ? remaining : text;
}

function shouldShowSeparateBismillah(surahNumber) {
  return surahNumber !== 1 && surahNumber !== 9;
}

/* =========================================================
   SURAH LIST
   ========================================================= */

async function loadSurahList() {
  const data = await fetchJSON(`${API_BASE}/surah`);

  state.surahs = data;

  $("surahCount").textContent = `${data.length} chapters`;

  renderSurahList();

  await loadSurah(1);
}

function renderSurahList() {
  const query = $("surahSearch").value.trim().toLowerCase();

  const filtered = state.surahs.filter(surah => {
    return (
      surah.englishName.toLowerCase().includes(query) ||
      surah.englishNameTranslation.toLowerCase().includes(query) ||
      String(surah.number).includes(query) ||
      surah.name.includes(query)
    );
  });

  if (!filtered.length) {
    $("surahList").innerHTML =
      '<div class="loading-state">No Surahs found.</div>';
    return;
  }

  $("surahList").innerHTML = filtered.map(surah => `
    <button
      class="surah-item ${surah.number === state.selectedSurah ? "selected" : ""}"
      data-surah="${surah.number}"
      type="button"
    >
      <span class="surah-index">${String(surah.number).padStart(2, "0")}</span>
      <span class="surah-info">
        <strong>${escapeHTML(surah.englishName)}</strong>
        <small>${escapeHTML(surah.englishNameTranslation)} · ${surah.numberOfAyahs} verses</small>
      </span>
      <span class="surah-arabic">${escapeHTML(surah.name)}</span>
    </button>
  `).join("");

  $("surahList").querySelectorAll("[data-surah]").forEach(button => {
    button.addEventListener("click", () => {
      loadSurah(Number(button.dataset.surah));
      $("sidebar").classList.remove("mobile-open");
    });
  });
}

/* =========================================================
   LOAD SURAH
   ========================================================= */

async function loadSurah(surahNumber) {
  if (state.isLoadingSurah) {
    // Allow a newer selection to replace the previous request.
  }

  const requestSurah = surahNumber;
  state.selectedSurah = surahNumber;
  state.isLoadingSurah = true;

  renderSurahList();

  $("readerError").hidden = true;
  $("verseList").innerHTML = '<div class="loading-state">Loading verses…</div>';

  const surah = state.surahs.find(item => item.number === surahNumber);

  if (!surah) {
    state.isLoadingSurah = false;
    return;
  }

  $("surahNumber").textContent = String(surah.number).padStart(2, "0");
  $("surahTitle").textContent = surah.englishName;
  $("surahSubtitle").textContent =
    `${surah.englishNameTranslation} · ${surah.numberOfAyahs} verses`;
  $("surahMeaning").textContent = surah.englishNameTranslation;
  $("surahIntro").querySelector("h2").textContent = surah.name;

  $("bismillah").hidden = !shouldShowSeparateBismillah(surahNumber);

  try {
    const [arabicData, translationData] = await Promise.all([
      fetchJSON(`${API_BASE}/surah/${surahNumber}/quran-uthmani`),
      fetchJSON(`${API_BASE}/surah/${surahNumber}/${state.currentTranslation}`)
    ]);

    // Prevent an older network response from replacing a newer selection.
    if (requestSurah !== state.selectedSurah) return;

    state.arabicVerses = arabicData.ayahs;
    state.translatedVerses = translationData.ayahs;

    if (
      shouldShowSeparateBismillah(surahNumber) &&
      state.arabicVerses.length
    ) {
      state.arabicVerses[0] = {
        ...state.arabicVerses[0],
        text: removeLeadingBismillah(state.arabicVerses[0].text)
      };
    }

    renderVerses();
  } catch (error) {
    if (requestSurah === state.selectedSurah) {
      $("verseList").innerHTML = "";
      $("readerError").textContent =
        `Unable to load this Surah. ${error.message}. Please check your internet connection and try again.`;
      $("readerError").hidden = false;
    }
  } finally {
    if (requestSurah === state.selectedSurah) {
      state.isLoadingSurah = false;
    }
  }
}

/* =========================================================
   VERSE RENDERING
   ========================================================= */

function isBookmarked(surahNumber, ayahNumber) {
  return state.bookmarks.some(bookmark =>
    bookmark.surah_number === surahNumber &&
    bookmark.ayah_number === ayahNumber
  );
}

function renderVerses() {
  if (!state.arabicVerses.length) {
    $("verseList").innerHTML =
      '<div class="loading-state">No verses available.</div>';
    return;
  }

  $("verseList").innerHTML = state.arabicVerses.map((ayah, index) => {
    const translation = state.translatedVerses[index];
    const ayahNumber = ayah.numberInSurah;
    const saved = isBookmarked(state.selectedSurah, ayahNumber);

    return `
      <article class="verse-card" id="ayah-${ayahNumber}">
        <div class="verse-header">
          <span class="verse-number">${state.selectedSurah}:${ayahNumber}</span>
          <div class="verse-actions">
            <button
              class="verse-action"
              data-action="play"
              data-index="${index}"
              type="button"
              aria-label="Play verse ${ayahNumber}"
            >▶ Listen</button>
            <button
              class="verse-action ${saved ? "saved" : ""}"
              data-action="bookmark"
              data-index="${index}"
              type="button"
            >${saved ? "♥ Saved" : "♡ Save"}</button>
            <button
              class="verse-action"
              data-action="read"
              data-index="${index}"
              type="button"
            >✓ Read</button>
          </div>
        </div>
        <p class="verse-arabic arabic">${escapeHTML(ayah.text)}</p>
        <p class="verse-translation">${escapeHTML(translation?.text || "Translation unavailable.")}</p>
      </article>
    `;
  }).join("");

  $("verseList").querySelectorAll("[data-action]").forEach(button => {
    button.addEventListener("click", () => {
      const index = Number(button.dataset.index);
      const action = button.dataset.action;
      const ayah = state.arabicVerses[index];

      if (!ayah) return;

      if (action === "play") {
        playAyah(state.selectedSurah, ayah.numberInSurah);
      } else if (action === "bookmark") {
        toggleBookmark(state.selectedSurah, ayah.numberInSurah);
      } else if (action === "read") {
        recordReading();
        button.textContent = "✓ Read";
        button.classList.add("saved");
      }
    });
  });
}

/* =========================================================
   TRANSLATION AND FONT SETTINGS
   ========================================================= */

async function changeTranslation(edition) {
  state.currentTranslation = edition;
  await loadSurah(state.selectedSurah);
}

function changeArabicFontSize(amount) {
  state.arabicFontSize = Math.min(
    54,
    Math.max(24, state.arabicFontSize + amount)
  );

  document.documentElement.style.setProperty(
    "--arabic-size",
    `${state.arabicFontSize}px`
  );
}

/* =========================================================
   AUDIO PLAYER
   ========================================================= */

function showAudioDock(title, subtitle) {
  $("audioDock").hidden = false;
  $("audioTitle").textContent = title;
  $("audioSubtitle").textContent = subtitle;
}

function stopAudio() {
  state.audio.pause();
  state.audio.removeAttribute("src");
  state.audio.load();

  state.currentAudio = null;
  state.currentAudioType = null;
  state.currentAyahIndex = -1;

  $("audioDock").hidden = true;
}

function playAyah(surahNumber, ayahNumber) {
  const globalNumber = globalAyahNumber(surahNumber, ayahNumber);

  state.currentAudioType = "ayah";
  state.currentSurahAudio = surahNumber;
  state.currentAyahIndex = ayahNumber - 1;

  const url = `${AUDIO_BASE}/${AUDIO_AYAH_QUALITY}/${RECITER}/${globalNumber}.mp3`;

  state.audio.src = url;
  state.audio.load();

  showAudioDock(
    `Surah ${surahNumber}, Ayah ${ayahNumber}`,
    "Mishary Rashid Alafasy"
  );

  state.audio.play().catch(() => {
    $("audioSubtitle").textContent = "Unable to start playback. Try again.";
  });
}

function playFullSurah(surahNumber) {
  const url =
    `https://cdn.islamic.network/quran/audio-surah/128/${RECITER}/${surahNumber}.mp3`;

  state.currentAudioType = "surah";
  state.currentSurahAudio = surahNumber;
  state.currentAyahIndex = -1;

  state.audio.src = url;
  state.audio.load();

  const surah = state.surahs.find(item => item.number === surahNumber);

  showAudioDock(
    surah ? surah.englishName : `Surah ${surahNumber}`,
    "Full Surah · Mishary Rashid Alafasy"
  );

  state.audio.play().catch(() => {
    $("audioSubtitle").textContent = "Unable to start playback. Try again.";
  });
}

function playNextAyah() {
  if (state.currentAudioType !== "ayah") return;

  const currentSurah = state.surahs.find(
    item => item.number === state.currentSurahAudio
  );

  if (!currentSurah) return;

  const nextAyah = state.currentAyahIndex + 2;

  if (nextAyah <= currentSurah.numberOfAyahs) {
    playAyah(state.currentSurahAudio, nextAyah);
    return;
  }

  if (state.currentSurahAudio < 114) {
    playAyah(state.currentSurahAudio + 1, 1);
  }
}

function playPreviousAyah() {
  if (state.currentAudioType !== "ayah") return;

  const previousAyah = state.currentAyahIndex;

  if (previousAyah >= 1) {
    playAyah(state.currentSurahAudio, previousAyah);
    return;
  }

  if (state.currentSurahAudio > 1) {
    const previousSurah = state.surahs.find(
      item => item.number === state.currentSurahAudio - 1
    );

    if (previousSurah) {
      playAyah(previousSurah.number, previousSurah.numberOfAyahs);
    }
  }
}

function updateAudioUI() {
  const current = state.audio.currentTime || 0;
  const duration = state.audio.duration || 0;

  $("audioTime").textContent =
    `${formatTime(current)} / ${formatTime(duration)}`;

  $("audioSeek").value =
    duration > 0 ? String((current / duration) * 100) : "0";

  $("audioToggle").textContent = state.audio.paused ? "▶" : "Ⅱ";
  $("audioToggle").setAttribute(
    "aria-label",
    state.audio.paused ? "Play" : "Pause"
  );
}

function setupAudio() {
  state.audio.addEventListener("timeupdate", updateAudioUI);
  state.audio.addEventListener("loadedmetadata", updateAudioUI);
  state.audio.addEventListener("play", updateAudioUI);
  state.audio.addEventListener("pause", updateAudioUI);

  state.audio.addEventListener("ended", () => {
    if (state.currentAudioType === "ayah") {
      if (state.repeatAyah) {
        state.audio.currentTime = 0;
        state.audio.play();
      } else {
        playNextAyah();
      }
    } else {
      $("audioSubtitle").textContent = "Playback finished";
      updateAudioUI();
    }
  });

  $("audioToggle").addEventListener("click", () => {
    if (!state.audio.src) return;

    if (state.audio.paused) {
      state.audio.play().catch(() => {});
    } else {
      state.audio.pause();
    }
  });

  $("audioNext").addEventListener("click", () => {
    if (state.currentAudioType === "ayah") {
      playNextAyah();
    } else {
      playFullSurah(Math.min(114, state.currentSurahAudio + 1));
    }
  });

  $("audioPrevious").addEventListener("click", () => {
    if (state.currentAudioType === "ayah") {
      playPreviousAyah();
    } else {
      playFullSurah(Math.max(1, state.currentSurahAudio - 1));
    }
  });

  $("audioSeek").addEventListener("input", event => {
    if (Number.isFinite(state.audio.duration)) {
      state.audio.currentTime =
        (Number(event.target.value) / 100) * state.audio.duration;
    }
  });

  $("audioClose").addEventListener("click", stopAudio);
}

/* =========================================================
   DAILY VERSE
   ========================================================= */

async function loadDailyAyah() {
  try {
    const allAyahs = await fetchJSON(`${API_BASE}/quran/en.sahih`);

    if (!Array.isArray(allAyahs.ayahs) || !allAyahs.ayahs.length) {
      throw new Error("Daily verse unavailable.");
    }

    const daysSinceEpoch = Math.floor(
      Date.now() / 86400000
    );

    const selected = allAyahs.ayahs[
      daysSinceEpoch % allAyahs.ayahs.length
    ];

    state.dailyAyah = selected;

    const arabicData = await fetchJSON(
      `${API_BASE}/ayah/${selected.number}/quran-uthmani`
    );

    $("dailyArabic").textContent = arabicData.text;
    $("dailyTranslation").textContent = selected.text;
    $("dailyReference").textContent =
      `${selected.surah.englishName} · ${selected.surah.number}:${selected.numberInSurah}`;

    $("dailyPlay").onclick = () => {
      playAyah(selected.surah.number, selected.numberInSurah);
    };

    $("dailyBookmark").onclick = () => {
      toggleBookmark(selected.surah.number, selected.numberInSurah);
    };
  } catch (error) {
    $("dailyArabic").textContent = "Unable to load today's verse.";
    $("dailyTranslation").textContent =
      "Please check your connection and refresh the page.";
    $("dailyReference").textContent = "";
  }
}

/* =========================================================
   BOOKMARKS
   ========================================================= */

function loadLocalBookmarks() {
  state.bookmarks = getLocalJSON(STORAGE.bookmarks, []);
}

async function saveBookmarkToDatabase(surahNumber, ayahNumber) {
  if (!supabaseClient || !state.user) return false;

  const { error } = await supabaseClient
    .from("bookmarks")
    .upsert({
      user_id: state.user.id,
      surah_number: surahNumber,
      ayah_number: ayahNumber
    }, {
      onConflict: "user_id,surah_number,ayah_number"
    });

  if (error) {
    console.error("Bookmark save error:", error);
    return false;
  }

  return true;
}

async function toggleBookmark(surahNumber, ayahNumber) {
  const existing = state.bookmarks.find(bookmark =>
    bookmark.surah_number === surahNumber &&
    bookmark.ayah_number === ayahNumber
  );

  if (state.user && supabaseClient) {
    if (existing) {
      const { error } = await supabaseClient
        .from("bookmarks")
        .delete()
        .eq("user_id", state.user.id)
        .eq("surah_number", surahNumber)
        .eq("ayah_number", ayahNumber);

      if (error) {
        console.error(error);
        return;
      }
    } else {
      const saved = await saveBookmarkToDatabase(
        surahNumber,
        ayahNumber
      );

      if (!saved) return;
    }

    await loadBookmarksFromDatabase();
  } else {
    if (existing) {
      state.bookmarks = state.bookmarks.filter(bookmark =>
        !(bookmark.surah_number === surahNumber &&
          bookmark.ayah_number === ayahNumber)
      );
    } else {
      state.bookmarks.push({
        surah_number: surahNumber,
        ayah_number: ayahNumber
      });
    }

    setLocalJSON(STORAGE.bookmarks, state.bookmarks);
  }

  renderVerses();
  updateProgressUI();
  renderBookmarks();
}

async function loadBookmarksFromDatabase() {
  if (!supabaseClient || !state.user) return;

  const { data, error } = await supabaseClient
    .from("bookmarks")
    .select("id,surah_number,ayah_number")
    .eq("user_id", state.user.id)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Could not load bookmarks:", error);
    return;
  }

  state.bookmarks = data || [];
}

async function getAyahForBookmark(bookmark) {
  const surah = state.surahs.find(
    item => item.number === bookmark.surah_number
  );

  if (!surah) return null;

  return {
    surahName: surah.englishName,
    reference: `${bookmark.surah_number}:${bookmark.ayah_number}`
  };
}

async function renderBookmarks() {
  $("bookmarkCount").textContent = state.bookmarks.length;

  if (!state.bookmarks.length) {
    $("bookmarksList").innerHTML =
      '<p class="empty-bookmarks">You have not saved any verses yet.</p>';
    return;
  }

  const rows = await Promise.all(
    state.bookmarks.map(async bookmark => {
      const details = await getAyahForBookmark(bookmark);

      if (!details) return "";

      return `
        <div class="bookmark-row">
          <div>
            <strong>${escapeHTML(details.surahName)}</strong>
            <small>Ayah ${bookmark.ayah_number} · ${details.reference}</small>
          </div>
          <button
            type="button"
            data-open-bookmark="${bookmark.surah_number}"
            data-ayah="${bookmark.ayah_number}"
          >Open verse →</button>
        </div>
      `;
    })
  );

  $("bookmarksList").innerHTML = rows.join("");

  $("bookmarksList").querySelectorAll("[data-open-bookmark]").forEach(button => {
    button.addEventListener("click", async () => {
      const surahNumber = Number(button.dataset.openBookmark);
      const ayahNumber = Number(button.dataset.ayah);

      closeBookmarksModal();

      if (state.selectedSurah !== surahNumber) {
        await loadSurah(surahNumber);
      }

      document.getElementById(`ayah-${ayahNumber}`)?.scrollIntoView({
        behavior: "smooth",
        block: "center"
      });
    });
  });
}

function openBookmarksModal() {
  $("bookmarksModal").hidden = false;
  renderBookmarks();
}

function closeBookmarksModal() {
  $("bookmarksModal").hidden = true;
}

/* =========================================================
   READING PROGRESS
   ========================================================= */

function loadLocalActivity() {
  return getLocalJSON(STORAGE.activity, {});
}

async function loadActivityFromDatabase() {
  if (!supabaseClient || !state.user) return null;

  const { data, error } = await supabaseClient
    .from("reading_activity")
    .select("reading_date,ayah_count")
    .eq("user_id", state.user.id);

  if (error) {
    console.error("Activity loading error:", error);
    return null;
  }

  const activity = {};

  (data || []).forEach(row => {
    activity[row.reading_date] = row.ayah_count;
  });

  return activity;
}

async function recordReading() {
  const date = todayKey();

  if (state.user && supabaseClient) {
    const { data, error } = await supabaseClient
      .from("reading_activity")
      .select("ayah_count")
      .eq("user_id", state.user.id)
      .eq("reading_date", date)
      .maybeSingle();

    if (error) {
      console.error(error);
      return;
    }

    const newCount = (data?.ayah_count || 0) + 1;

    const { error: saveError } = await supabaseClient
      .from("reading_activity")
      .upsert({
        user_id: state.user.id,
        reading_date: date,
        ayah_count: newCount
      }, {
        onConflict: "user_id,reading_date"
      });

    if (saveError) {
      console.error(saveError);
      return;
    }
  } else {
    const activity = loadLocalActivity();
    activity[date] = (activity[date] || 0) + 1;
    setLocalJSON(STORAGE.activity, activity);
  }

  await updateProgressUI();
}

async function updateProgressUI() {
  let activity = loadLocalActivity();

  if (state.user && supabaseClient) {
    const databaseActivity = await loadActivityFromDatabase();

    if (databaseActivity) {
      activity = databaseActivity;
    }
  }

  const todayCount = activity[todayKey()] || 0;

  let streak = 0;
  const date = new Date();

  if (!activity[todayKey()]) {
    date.setDate(date.getDate() - 1);
  }

  while (true) {
    const key = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join("-");

    if (!activity[key]) break;

    streak++;
    date.setDate(date.getDate() - 1);
  }

  const goal = getDailyGoal();

  $("versesRead").textContent = todayCount;
  $("streakCount").textContent = `${streak} ${streak === 1 ? "day" : "days"}`;
  $("bookmarkCount").textContent = state.bookmarks.length;
  $("dailyGoal").value = goal;

  const percent = Math.min(100, (todayCount / goal) * 100);

  $("goalProgress").style.width = `${percent}%`;
  $("goalStatus").textContent =
    `${todayCount} of ${goal} verses read today`;
}

function getDailyGoal() {
  const value = Number(localStorage.getItem(STORAGE.goal) || 10);
  return Math.min(500, Math.max(1, Number.isFinite(value) ? value : 10));
}

async function saveDailyGoal() {
  const value = Number($("dailyGoal").value);

  if (!Number.isInteger(value) || value < 1 || value > 500) {
    $("goalStatus").textContent = "Choose a goal between 1 and 500.";
    return;
  }

  localStorage.setItem(STORAGE.goal, String(value));

  if (state.user && supabaseClient) {
    const { error } = await supabaseClient
      .from("profiles")
      .upsert({
        id: state.user.id,
        daily_goal: value
      }, {
        onConflict: "id"
      });

    if (error) console.error("Goal save error:", error);
  }

  updateProgressUI();
}

/* =========================================================
   AUTHENTICATION
   ========================================================= */

function setAuthMode(mode) {
  state.authMode = mode;

  document.querySelectorAll(".account-tab").forEach(button => {
    button.classList.toggle("active", button.dataset.mode === mode);
  });

  $("authSubmit").textContent =
    mode === "login" ? "Sign in" : "Create account";

  $("authPassword").autocomplete =
    mode === "login" ? "current-password" : "new-password";

  $("authMessage").textContent = "";
}

function updateAuthUI() {
  const signedIn = Boolean(state.user);

  $("authForm").hidden = signedIn;
  $("signedInPanel").hidden = !signedIn;

  $("accountButton").textContent = signedIn ? "My account" : "Account";

  if (signedIn) {
    $("signedInEmail").textContent = state.user.email || "";
  }
}

async function handleAuthSubmit(event) {
  event.preventDefault();

  if (!supabaseClient) {
    $("authMessage").textContent = "Authentication is currently unavailable.";
    return;
  }

  const email = $("authEmail").value.trim();
  const password = $("authPassword").value;

  $("authSubmit").disabled = true;
  $("authMessage").textContent = "Please wait…";

  try {
    let result;

    if (state.authMode === "signup") {
      result = await supabaseClient.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: window.location.origin
        }
      });
    } else {
      result = await supabaseClient.auth.signInWithPassword({
        email,
        password
      });
    }

    if (result.error) throw result.error;

    if (
      state.authMode === "signup" &&
      !result.data.session
    ) {
      $("authMessage").textContent =
        "Account created. Check your email if confirmation is required.";
    } else {
      $("authMessage").textContent = "Signed in successfully.";
    }
  } catch (error) {
    $("authMessage").textContent = error.message || "Authentication failed.";
  } finally {
    $("authSubmit").disabled = false;
  }
}

async function resetPassword() {
  if (!supabaseClient) {
    $("authMessage").textContent = "Authentication is unavailable.";
    return;
  }

  const email = $("authEmail").value.trim();

  if (!email) {
    $("authMessage").textContent =
      "Enter your email address first.";
    return;
  }

  const { error } = await supabaseClient.auth.resetPasswordForEmail(
    email,
    {
      redirectTo: window.location.origin
    }
  );

  $("authMessage").textContent = error
    ? error.message
    : "If an account exists, a password-reset email has been sent.";
}

async function signOut() {
  if (!supabaseClient) return;

  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    console.error(error);
    return;
  }

  state.user = null;
  loadLocalBookmarks();
  updateAuthUI();
  renderVerses();
  renderBookmarks();
  updateProgressUI();
}

async function loadUserData() {
  if (!supabaseClient || !state.user) return;

  await loadBookmarksFromDatabase();

  const { data: profile, error } = await supabaseClient
    .from("profiles")
    .select("daily_goal")
    .eq("id", state.user.id)
    .maybeSingle();

  if (!error && profile?.daily_goal) {
    localStorage.setItem(STORAGE.goal, String(profile.daily_goal));
  }

  renderVerses();
  renderBookmarks();
  updateProgressUI();
}

function setupAuth() {
  if (!supabaseClient) {
    $("authMessage").textContent =
      "Authentication service could not be initialized.";
    return;
  }

  supabaseClient.auth.getSession().then(({ data, error }) => {
    if (error) console.error(error);

    state.user = data.session?.user || null;
    updateAuthUI();

    if (state.user) {
      loadUserData();
    }
  });

  supabaseClient.auth.onAuthStateChange((_event, session) => {
    state.user = session?.user || null;

    setTimeout(() => {
      updateAuthUI();

      if (state.user) {
        loadUserData();
      } else {
        loadLocalBookmarks();
        renderVerses();
        renderBookmarks();
        updateProgressUI();
      }
    }, 0);
  });
}

/* =========================================================
   EVENT LISTENERS
   ========================================================= */

function setupEvents() {
  $("surahSearch").addEventListener("input", renderSurahList);

  $("translationSelect").addEventListener("change", event => {
    changeTranslation(event.target.value);
  });

  $("fontIncrease").addEventListener("click", () => {
    changeArabicFontSize(2);
  });

  $("fontDecrease").addEventListener("click", () => {
    changeArabicFontSize(-2);
  });

  $("saveGoal").addEventListener("click", saveDailyGoal);

  $("openBookmarks").addEventListener("click", openBookmarksModal);
  $("closeBookmarks").addEventListener("click", closeBookmarksModal);

  $("bookmarksModal").addEventListener("click", event => {
    if (event.target === $("bookmarksModal")) {
      closeBookmarksModal();
    }
  });

  $("authForm").addEventListener("submit", handleAuthSubmit);
  $("resetPassword").addEventListener("click", resetPassword);
  $("signOut").addEventListener("click", signOut);

  document.querySelectorAll(".account-tab").forEach(button => {
    button.addEventListener("click", () => {
      setAuthMode(button.dataset.mode);
    });
  });

  $("accountButton").addEventListener("click", () => {
    $("account").scrollIntoView({ behavior: "smooth" });
  });

  $("mobileMenuButton").addEventListener("click", () => {
    $("topnav").classList.toggle("open");
  });

  document.querySelectorAll(".nav-link").forEach(link => {
    link.addEventListener("click", () => {
      $("topnav").classList.remove("open");
    });
  });

  document.querySelectorAll(".nav-link").forEach(link => {
    link.addEventListener("click", () => {
      document.querySelectorAll(".nav-link").forEach(item => {
        item.classList.toggle("active", item === link);
      });
    });
  });
}

/* =========================================================
   INITIALIZATION
   ========================================================= */

async function initialize() {
  $("todayDate").textContent = new Date().toLocaleDateString(
    undefined,
    {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric"
    }
  );

  $("footerYear").textContent = new Date().getFullYear();

  loadLocalBookmarks();
  setupAudio();
  setupEvents();
  setupAuth();

  await Promise.all([
    loadSurahList(),
    loadDailyAyah()
  ]);

  await renderBookmarks();
  await updateProgressUI();
}

document.addEventListener("DOMContentLoaded", () => {
  initialize().catch(error => {
    console.error("Website initialization failed:", error);

    $("surahList").innerHTML =
      '<div class="loading-state">Unable to load the Qur’an. Please refresh the page.</div>';
  });
});
