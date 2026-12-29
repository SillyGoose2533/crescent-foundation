
"use strict";

/* =========================================================
   THE CRESCENT FOUNDATION
   Main application — matched to the current index.html
   ========================================================= */

/* SUPABASE */
const SUPABASE_URL = "https://igvhbhmuzlrcxcjuugpy.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_jG0iqS7LhdTl3cpwaaIgzA_t7PmyXnC";

const supabaseClient = window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
  : null;

/* API AND AUDIO */
const API_BASE = "https://api.alquran.cloud/v1";
const AUDIO_BASE = "https://cdn.islamic.network/quran/audio";
const RECITER = "ar.alafasy";
const AUDIO_QUALITY = 128;

const STORAGE = {
  bookmarks: "crescent_bookmarks_v1",
  activity: "crescent_activity_v1",
  goal: "crescent_daily_goal_v1"
};

const BISMILLAH = "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ";

const $ = id => document.getElementById(id);

const state = {
  surahs: [],
  selectedSurah: 1,
  arabicVerses: [],
  translatedVerses: [],
  currentTranslation: "en.sahih",
  arabicFontSize: 35,
  dailyAyah: null,
  bookmarks: [],
  user: null,
  authMode: "login",
  audio: new Audio(),
  currentAudioType: null,
  currentSurahAudio: 1,
  currentAyahIndex: -1,
  repeatAyah: false,
  isLoadingSurah: false
};

/* =========================================================
   GENERAL HELPERS
   ========================================================= */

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

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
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

  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);

  return `${minutes}:${String(remaining).padStart(2, "0")}`;
}

async function fetchJSON(url) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`API request failed: ${response.status}`);
  }

  const result = await response.json();

  if (result.code && result.code !== 200) {
    throw new Error(result.status || "Qur'an API error.");
  }

  if (result.data === undefined || result.data === null) {
    throw new Error("The API returned an empty response.");
  }

  return result.data;
}

/* =========================================================
   ARABIC AND BISMILLAH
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

  const remaining = String(text)
    .slice(cutPosition)
    .replace(
      /^[\s\u0640\u064B-\u065F\u0670\u06D6-\u06ED۞۝]+/u,
      ""
    )
    .trim();

  return remaining || text;
}

function shouldShowSeparateBismillah(surahNumber) {
  return surahNumber !== 1 && surahNumber !== 9;
}

/* =========================================================
   SURAH LIST
   ========================================================= */

async function loadSurahList() {
  try {
    const data = await fetchJSON(`${API_BASE}/surah`);

    state.surahs = data;

    $("surahCount").textContent = `${data.length} chapters`;

    renderSurahList();

    await loadSurah(1);
  } catch (error) {
    console.error("Surah list error:", error);

    $("surahList").innerHTML =
      '<div class="loading-state">Unable to load chapters. Please refresh.</div>';
  }
}

function renderSurahList() {
  const query = $("surahSearch").value.trim().toLowerCase();

  const filtered = state.surahs.filter(surah =>
    surah.englishName.toLowerCase().includes(query) ||
    surah.englishNameTranslation.toLowerCase().includes(query) ||
    surah.name.includes(query) ||
    String(surah.number).includes(query)
  );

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
      <span class="surah-index">
        ${String(surah.number).padStart(2, "0")}
      </span>

      <span class="surah-info">
        <strong>${escapeHTML(surah.englishName)}</strong>
        <small>
          ${escapeHTML(surah.englishNameTranslation)}
          · ${surah.numberOfAyahs} verses
        </small>
      </span>

      <span class="surah-arabic">
        ${escapeHTML(surah.name)}
      </span>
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
  const requestSurah = surahNumber;

  state.selectedSurah = surahNumber;
  state.isLoadingSurah = true;

  renderSurahList();

  $("readerError").hidden = true;
  $("verseList").innerHTML =
    '<div class="loading-state">Loading verses…</div>';

  const surah = state.surahs.find(item => item.number === surahNumber);

  if (!surah) {
    state.isLoadingSurah = false;
    return;
  }

  $("surahNumber").textContent =
    String(surah.number).padStart(2, "0");

  $("surahTitle").textContent = surah.englishName;

  $("surahSubtitle").textContent =
    `${surah.englishNameTranslation} · ${surah.numberOfAyahs} verses`;

  $("surahMeaning").textContent = surah.englishNameTranslation;

  $("surahIntro").querySelector("h2").textContent = surah.name;

  $("bismillah").hidden =
    !shouldShowSeparateBismillah(surahNumber);

  try {
    const [arabicData, translationData] = await Promise.all([
      fetchJSON(
        `${API_BASE}/surah/${surahNumber}/quran-uthmani`
      ),
      fetchJSON(
        `${API_BASE}/surah/${surahNumber}/${state.currentTranslation}`
      )
    ]);

    if (requestSurah !== state.selectedSurah) return;

    state.arabicVerses = arabicData.ayahs;
    state.translatedVerses = translationData.ayahs;

    if (
      shouldShowSeparateBismillah(surahNumber) &&
      state.arabicVerses.length
    ) {
      state.arabicVerses[0] = {
        ...state.arabicVerses[0],
        text: removeLeadingBismillah(
          state.arabicVerses[0].text
        )
      };
    }

    renderVerses();

  } catch (error) {
    console.error("Surah loading error:", error);

    if (requestSurah === state.selectedSurah) {
      $("verseList").innerHTML = "";
      $("readerError").textContent =
        `Unable to load this Surah: ${error.message}`;

      $("readerError").hidden = false;
    }

  } finally {
    if (requestSurah === state.selectedSurah) {
      state.isLoadingSurah = false;
    }
  }
}

/* =========================================================
   VERSE DISPLAY
   ========================================================= */

function isBookmarked(surahNumber, ayahNumber) {
  return state.bookmarks.some(bookmark =>
    Number(bookmark.surah_number) === surahNumber &&
    Number(bookmark.ayah_number) === ayahNumber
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

    const saved = isBookmarked(
      state.selectedSurah,
      ayahNumber
    );

    return `
      <article class="verse-card" id="ayah-${ayahNumber}">

        <div class="verse-header">
          <span class="verse-number">
            ${state.selectedSurah}:${ayahNumber}
          </span>

          <div class="verse-actions">
            <button
              class="verse-action"
              data-action="play"
              data-index="${index}"
              type="button"
              aria-label="Play verse"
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

        <p
          class="verse-arabic arabic"
          style="font-size: ${state.arabicFontSize}px"
          dir="rtl"
        >${escapeHTML(ayah.text)}</p>

        <p class="verse-translation">
          ${escapeHTML(
            translation?.text || "Translation unavailable."
          )}
        </p>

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
      }

      if (action === "bookmark") {
        toggleBookmark(
          state.selectedSurah,
          ayah.numberInSurah
        );
      }

      if (action === "read") {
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

  document.querySelectorAll(".verse-arabic").forEach(element => {
    element.style.fontSize =
      `${state.arabicFontSize}px`;
  });
}

/* =========================================================
   DAILY VERSE
   ========================================================= */

async function loadDailyAyah() {
  const arabicElement = $("dailyArabic");
  const translationElement = $("dailyTranslation");
  const referenceElement = $("dailyReference");

  try {
    /*
      The Qur'an endpoint returns:

      data.surahs[]
        └── ayahs[]

      It does NOT return data.ayahs directly.

      We flatten the Surahs into one list so we can
      select a verse from the entire Qur'an.
    */

    const quranData = await fetchJSON(
      `${API_BASE}/quran/en.sahih`
    );

    let allAyahs = [];

    if (Array.isArray(quranData.surahs)) {
      allAyahs = quranData.surahs.flatMap(surah =>
        (surah.ayahs || []).map(ayah => ({
          ...ayah,
          surah: {
            number: surah.number,
            englishName: surah.englishName,
            name: surah.name
          }
        }))
      );
    } else if (Array.isArray(quranData.ayahs)) {
      allAyahs = quranData.ayahs;
    }

    if (!allAyahs.length) {
      throw new Error("No verses were returned by the Qur'an API.");
    }

    const dayNumber = Math.floor(
      Date.now() / 86400000
    );

    const selected =
      allAyahs[dayNumber % allAyahs.length];

    if (
      !selected ||
      !selected.number ||
      !selected.numberInSurah ||
      !selected.surah?.number
    ) {
      throw new Error("The selected verse is incomplete.");
    }

    state.dailyAyah = selected;

    const arabicData = await fetchJSON(
      `${API_BASE}/ayah/${selected.number}/quran-uthmani`
    );

    if (!arabicData.text) {
      throw new Error("Arabic verse text was unavailable.");
    }

    arabicElement.textContent = arabicData.text;
    translationElement.textContent = selected.text;

    referenceElement.textContent =
      `${selected.surah.englishName} · ${selected.surah.number}:${selected.numberInSurah}`;

    $("dailyPlay").onclick = () => {
      playAyah(
        selected.surah.number,
        selected.numberInSurah
      );
    };

    $("dailyBookmark").onclick = () => {
      toggleBookmark(
        selected.surah.number,
        selected.numberInSurah
      );
    };

  } catch (error) {
    console.error("Daily Verse error:", error);

    arabicElement.textContent =
      "Unable to load today's verse.";

    translationElement.textContent =
      "The verse service could not be reached. Please refresh the page.";

    referenceElement.textContent = "";
  }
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

  state.currentAudioType = null;
  state.currentAyahIndex = -1;

  $("audioDock").hidden = true;
}

function getGlobalAyahNumber(surahNumber, ayahNumber) {
  const previousSurahs = state.surahs.filter(
    surah => surah.number < surahNumber
  );

  const previousCount = previousSurahs.reduce(
    (total, surah) => total + surah.numberOfAyahs,
    0
  );

  return previousCount + ayahNumber;
}

function playAyah(surahNumber, ayahNumber) {
  const globalNumber = getGlobalAyahNumber(
    surahNumber,
    ayahNumber
  );

  const surah = state.surahs.find(
    item => item.number === surahNumber
  );

  state.currentAudioType = "ayah";
  state.currentSurahAudio = surahNumber;
  state.currentAyahIndex = ayahNumber - 1;

  state.audio.src =
    `${AUDIO_BASE}/${AUDIO_QUALITY}/${RECITER}/${globalNumber}.mp3`;

  state.audio.load();

  showAudioDock(
    `${surah?.englishName || "Qur'an"} · Ayah ${ayahNumber}`,
    "Mishary Rashid Alafasy"
  );

  state.audio.play().catch(error => {
    console.error("Audio playback error:", error);
    $("audioSubtitle").textContent =
      "Unable to start playback.";
  });
}

function playFullSurah(surahNumber) {
  const surah = state.surahs.find(
    item => item.number === surahNumber
  );

  state.currentAudioType = "surah";
  state.currentSurahAudio = surahNumber;
  state.currentAyahIndex = -1;

  state.audio.src =
    `https://cdn.islamic.network/quran/audio-surah/128/${RECITER}/${surahNumber}.mp3`;

  state.audio.load();

  showAudioDock(
    surah?.englishName || `Surah ${surahNumber}`,
    "Full Surah · Mishary Rashid Alafasy"
  );

  state.audio.play().catch(error => {
    console.error("Audio playback error:", error);
    $("audioSubtitle").textContent =
      "Unable to start playback.";
  });
}

function playNextAyah() {
  if (state.currentAudioType !== "ayah") return;

  const surah = state.surahs.find(
    item => item.number === state.currentSurahAudio
  );

  if (!surah) return;

  const nextAyah = state.currentAyahIndex + 2;

  if (nextAyah <= surah.numberOfAyahs) {
    playAyah(state.currentSurahAudio, nextAyah);
  } else if (state.currentSurahAudio < 114) {
    playAyah(state.currentSurahAudio + 1, 1);
  }
}

function playPreviousAyah() {
  if (state.currentAudioType !== "ayah") return;

  const previousAyah = state.currentAyahIndex;

  if (previousAyah >= 1) {
    playAyah(state.currentSurahAudio, previousAyah);
  } else if (state.currentSurahAudio > 1) {
    const previousSurah = state.surahs.find(
      item => item.number === state.currentSurahAudio - 1
    );

    if (previousSurah) {
      playAyah(
        previousSurah.number,
        previousSurah.numberOfAyahs
      );
    }
  }
}

function updateAudioUI() {
  const current = state.audio.currentTime || 0;
  const duration = state.audio.duration || 0;

  $("audioTime").textContent =
    `${formatTime(current)} / ${formatTime(duration)}`;

  $("audioSeek").value =
    duration > 0
      ? String((current / duration) * 100)
      : "0";

  $("audioToggle").textContent =
    state.audio.paused ? "▶" : "Ⅱ";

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
    } else if (state.currentAudioType === "surah") {
      playFullSurah(
        Math.min(114, state.currentSurahAudio + 1)
      );
    }
  });

  $("audioPrevious").addEventListener("click", () => {
    if (state.currentAudioType === "ayah") {
      playPreviousAyah();
    } else if (state.currentAudioType === "surah") {
      playFullSurah(
        Math.max(1, state.currentSurahAudio - 1)
      );
    }
  });

  $("audioSeek").addEventListener("input", event => {
    if (Number.isFinite(state.audio.duration)) {
      state.audio.currentTime =
        (Number(event.target.value) / 100) *
        state.audio.duration;
    }
  });

  $("audioClose").addEventListener("click", stopAudio);
}

/* =========================================================
   BOOKMARKS
   ========================================================= */

function loadLocalBookmarks() {
  state.bookmarks = getLocalJSON(
    STORAGE.bookmarks,
    []
  );
}

async function loadBookmarksFromDatabase() {
  if (!supabaseClient || !state.user) return;

  const { data, error } = await supabaseClient
    .from("bookmarks")
    .select("id,surah_number,ayah_number")
    .eq("user_id", state.user.id)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Bookmark loading error:", error);
    return;
  }

  state.bookmarks = data || [];
}

async function toggleBookmark(surahNumber, ayahNumber) {
  const existing = state.bookmarks.find(bookmark =>
    Number(bookmark.surah_number) === surahNumber &&
    Number(bookmark.ayah_number) === ayahNumber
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
        console.error(error);
        return;
      }
    }

    await loadBookmarksFromDatabase();

  } else {
    if (existing) {
      state.bookmarks = state.bookmarks.filter(bookmark =>
        !(
          Number(bookmark.surah_number) === surahNumber &&
          Number(bookmark.ayah_number) === ayahNumber
        )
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
  renderBookmarks();
  updateProgressUI();
}

async function renderBookmarks() {
  $("bookmarkCount").textContent = state.bookmarks.length;

  if (!state.bookmarks.length) {
    $("bookmarksList").innerHTML =
      '<p class="empty-bookmarks">You have not saved any verses yet.</p>';
    return;
  }

  const rows = state.bookmarks.map(bookmark => {
    const surah = state.surahs.find(
      item => item.number === Number(bookmark.surah_number)
    );

    if (!surah) return "";

    return `
      <div class="bookmark-row">
        <div>
          <strong>${escapeHTML(surah.englishName)}</strong>
          <small>
            Ayah ${bookmark.ayah_number}
            · ${bookmark.surah_number}:${bookmark.ayah_number}
          </small>
        </div>

        <button
          type="button"
          data-open-bookmark="${bookmark.surah_number}"
          data-ayah="${bookmark.ayah_number}"
        >Open verse →</button>
      </div>
    `;
  }).join("");

  $("bookmarksList").innerHTML = rows;

  $("bookmarksList")
    .querySelectorAll("[data-open-bookmark]")
    .forEach(button => {
      button.addEventListener("click", async () => {
        const surahNumber =
          Number(button.dataset.openBookmark);

        const ayahNumber =
          Number(button.dataset.ayah);

        closeBookmarksModal();

        if (state.selectedSurah !== surahNumber) {
          await loadSurah(surahNumber);
        }

        document.getElementById(`ayah-${ayahNumber}`)
          ?.scrollIntoView({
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

function getDailyGoal() {
  const value = Number(
    localStorage.getItem(STORAGE.goal) || 10
  );

  return Math.min(
    500,
    Math.max(1, Number.isFinite(value) ? value : 10)
  );
}

async function updateProgressUI() {
  let activity = loadLocalActivity();

  if (state.user && supabaseClient) {
    const databaseActivity =
      await loadActivityFromDatabase();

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

  $("streakCount").textContent =
    `${streak} ${streak === 1 ? "day" : "days"}`;

  $("bookmarkCount").textContent =
    state.bookmarks.length;

  $("dailyGoal").value = goal;

  const percentage = Math.min(
    100,
    (todayCount / goal) * 100
  );

  $("goalProgress").style.width = `${percentage}%`;

  $("goalStatus").textContent =
    `${todayCount} of ${goal} verses read today`;
}

async function saveDailyGoal() {
  const value = Number($("dailyGoal").value);

  if (!Number.isInteger(value) || value < 1 || value > 500) {
    $("goalStatus").textContent =
      "Choose a goal between 1 and 500.";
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
    button.classList.toggle(
      "active",
      button.dataset.mode === mode
    );
  });

  $("authSubmit").textContent =
    mode === "login" ? "Sign in" : "Create account";

  $("authPassword").autocomplete =
    mode === "login"
      ? "current-password"
      : "new-password";

  $("authMessage").textContent = "";
}

function updateAuthUI() {
  const signedIn = Boolean(state.user);

  $("authForm").hidden = signedIn;
  $("signedInPanel").hidden = !signedIn;

  $("accountButton").textContent =
    signedIn ? "My account" : "Account";

  if (signedIn) {
    $("signedInEmail").textContent =
      state.user.email || "";
  }
}

async function handleAuthSubmit(event) {
  event.preventDefault();

  if (!supabaseClient) {
    $("authMessage").textContent =
      "Authentication is currently unavailable.";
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
      $("authMessage").textContent =
        "Signed in successfully.";
    }

  } catch (error) {
    $("authMessage").textContent =
      error.message || "Authentication failed.";

  } finally {
    $("authSubmit").disabled = false;
  }
}

async function resetPassword() {
  if (!supabaseClient) {
    $("authMessage").textContent =
      "Authentication is unavailable.";
    return;
  }

  const email = $("authEmail").value.trim();

  if (!email) {
    $("authMessage").textContent =
      "Enter your email address first.";
    return;
  }

  const { error } =
    await supabaseClient.auth.resetPasswordForEmail(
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

  const { error } =
    await supabaseClient.auth.signOut();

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
    localStorage.setItem(
      STORAGE.goal,
      String(profile.daily_goal)
    );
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

  supabaseClient.auth.getSession().then(async ({ data, error }) => {
    if (error) console.error(error);

    state.user = data.session?.user || null;

    updateAuthUI();

    if (state.user) {
      await loadUserData();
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
  $("surahSearch").addEventListener(
    "input",
    renderSurahList
  );

  $("translationSelect").addEventListener(
    "change",
    event => changeTranslation(event.target.value)
  );

  $("fontIncrease").addEventListener(
    "click",
    () => changeArabicFontSize(2)
  );

  $("fontDecrease").addEventListener(
    "click",
    () => changeArabicFontSize(-2)
  );

  $("saveGoal").addEventListener(
    "click",
    saveDailyGoal
  );

  $("openBookmarks").addEventListener(
    "click",
    openBookmarksModal
  );

  $("closeBookmarks").addEventListener(
    "click",
    closeBookmarksModal
  );

  $("bookmarksModal").addEventListener("click", event => {
    if (event.target === $("bookmarksModal")) {
      closeBookmarksModal();
    }
  });

  $("authForm").addEventListener(
    "submit",
    handleAuthSubmit
  );

  $("resetPassword").addEventListener(
    "click",
    resetPassword
  );

  $("signOut").addEventListener(
    "click",
    signOut
  );

  document.querySelectorAll(".account-tab").forEach(button => {
    button.addEventListener("click", () => {
      setAuthMode(button.dataset.mode);
    });
  });

  $("accountButton").addEventListener("click", () => {
    $("account").scrollIntoView({
      behavior: "smooth"
    });
  });

  /*
    The navigation element in the supplied HTML has
    class="topnav", not id="topnav".
  */

  const topnav = document.querySelector(".topnav");

  $("mobileMenuButton").addEventListener("click", () => {
    topnav?.classList.toggle("open");
  });

  document.querySelectorAll(".nav-link").forEach(link => {
    link.addEventListener("click", () => {
      topnav?.classList.remove("open");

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
  $("todayDate").textContent =
    new Date().toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric"
    });

  $("footerYear").textContent =
    new Date().getFullYear();

  loadLocalBookmarks();

  /*
    Set up audio and page events before starting
    network requests. All IDs here exist in your HTML.
  */

  setupAudio();
  setupEvents();
  setupAuth();

  /*
    Load the Daily Verse independently from the Surah list.
    A failure in one request will not stop the other.
  */

  const results = await Promise.allSettled([
    loadSurahList(),
    loadDailyAyah()
  ]);

  results.forEach(result => {
    if (result.status === "rejected") {
      console.error(
        "Initialization task failed:",
        result.reason
      );
    }
  });

  await renderBookmarks();
  await updateProgressUI();
}

document.addEventListener("DOMContentLoaded", () => {
  initialize().catch(error => {
    console.error(
      "Website initialization failed:",
      error
    );

    $("readerError").textContent =
      "The website could not finish loading. Please refresh the page.";

    $("readerError").hidden = false;
  });
});
