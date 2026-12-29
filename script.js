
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
      surah.name.includes(query) ||
      String(surah.number).includes(query)
    );
  });

  $("surahList").innerHTML = filtered.map(surah => `
    <button
      class="surah-item ${surah.number === state.selectedSurah ? "active" : ""}"
      data-surah="${surah.number}"
      type="button"
    >
      <span class="surah-number">${surah.number}</span>

      <span class="surah-info">
        <strong>${escapeHTML(surah.englishName)}</strong>
        <small>${escapeHTML(surah.englishNameTranslation)}</small>
      </span>

      <span class="surah-arabic">${escapeHTML(surah.name)}</span>
    </button>
  `).join("");

  document.querySelectorAll(".surah-item").forEach(button => {
    button.addEventListener("click", () => {
      loadSurah(Number(button.dataset.surah));
    });
  });
}

/* =========================================================
   LOAD AND DISPLAY SURAH
   ========================================================= */

async function loadSurah(surahNumber) {
  if (state.isLoadingSurah) return;

  state.isLoadingSurah = true;
  state.selectedSurah = surahNumber;

  renderSurahList();

  $("versesContainer").innerHTML =
    '<div class="loading-state">Loading Qur’an verses…</div>';

  $("surahIntro").innerHTML = "";

  try {
    const translation = state.currentTranslation;

    const [arabicData, translationData] = await Promise.all([
      fetchJSON(`${API_BASE}/surah/${surahNumber}/quran-uthmani`),
      fetchJSON(`${API_BASE}/surah/${surahNumber}/${translation}`)
    ]);

    if (state.selectedSurah !== surahNumber) return;

    state.arabicVerses = arabicData.ayahs;
    state.translatedVerses = translationData.ayahs;

    renderSurahIntro(arabicData);
    renderVerses();

    $("readerTitle").textContent = arabicData.name;
    $("readerSubtitle").textContent =
      `${arabicData.englishName} · ${arabicData.englishNameTranslation}`;

    $("readerVerseCount").textContent =
      `${arabicData.numberOfAyahs} verses`;

    $("readerRevelation").textContent =
      arabicData.revelationType;

  } catch (error) {
    console.error("Surah loading error:", error);

    $("versesContainer").innerHTML =
      '<div class="loading-state">Unable to load this Surah. Please try again.</div>';
  } finally {
    state.isLoadingSurah = false;
  }
}

function renderSurahIntro(data) {
  const surah = data;

  const bismillah = shouldShowSeparateBismillah(surah.number)
    ? `<div class="bismillah">${BISMILLAH}</div>`
    : "";

  $("surahIntro").innerHTML = `
    <div class="surah-intro-card">
      <div class="surah-intro-arabic">${escapeHTML(surah.name)}</div>
      <h2>${escapeHTML(surah.englishName)}</h2>
      <p>${escapeHTML(surah.englishNameTranslation)}</p>
      <span>${surah.revelationType} · ${surah.numberOfAyahs} verses</span>
    </div>
    ${bismillah}
  `;
}

function renderVerses() {
  const arabic = state.arabicVerses;
  const translated = state.translatedVerses;

  if (!arabic.length || !translated.length) {
    return;
  }

  $("versesContainer").innerHTML = arabic.map((ayah, index) => {
    let arabicText = ayah.text;

    if (
      index === 0 &&
      shouldShowSeparateBismillah(state.selectedSurah)
    ) {
      arabicText = removeLeadingBismillah(arabicText);
    }

    const translation = translated[index]?.text || "";

    const isBookmarked = state.bookmarks.some(bookmark =>
      bookmark.surah_number === state.selectedSurah &&
      bookmark.ayah_number === ayah.numberInSurah
    );

    return `
      <article class="verse-card" id="ayah-${ayah.numberInSurah}">

        <div class="verse-top">
          <span class="verse-number">
            ${ayah.numberInSurah}
          </span>

          <div class="verse-actions">
            <button
              class="verse-action"
              type="button"
              data-play="${ayah.numberInSurah}"
              aria-label="Play verse"
              title="Play verse"
            >▶</button>

            <button
              class="verse-action ${isBookmarked ? "bookmarked" : ""}"
              type="button"
              data-bookmark="${ayah.numberInSurah}"
              aria-label="Bookmark verse"
              title="Bookmark verse"
            >${isBookmarked ? "★" : "☆"}</button>

            <button
              class="verse-action"
              type="button"
              data-mark-read="${ayah.numberInSurah}"
              aria-label="Mark as read"
              title="Mark as read"
            >✓</button>
          </div>
        </div>

        <div
          class="verse-arabic"
          style="font-size: ${state.arabicFontSize}px"
          dir="rtl"
        >
          ${escapeHTML(arabicText)}
        </div>

        <div class="verse-translation">
          ${escapeHTML(translation)}
        </div>

      </article>
    `;
  }).join("");

  document.querySelectorAll("[data-play]").forEach(button => {
    button.addEventListener("click", () => {
      playAyah(
        state.selectedSurah,
        Number(button.dataset.play)
      );
    });
  });

  document.querySelectorAll("[data-bookmark]").forEach(button => {
    button.addEventListener("click", () => {
      toggleBookmark(
        state.selectedSurah,
        Number(button.dataset.bookmark)
      );
    });
  });

  document.querySelectorAll("[data-mark-read]").forEach(button => {
    button.addEventListener("click", () => {
      recordReading();
    });
  });
}

/* =========================================================
   TRANSLATION AND FONT CONTROLS
   ========================================================= */

async function changeTranslation(edition) {
  state.currentTranslation = edition;

  await loadSurah(state.selectedSurah);
}

function changeArabicFontSize(amount) {
  state.arabicFontSize = Math.min(
    60,
    Math.max(20, state.arabicFontSize + amount)
  );

  document.querySelectorAll(".verse-arabic").forEach(element => {
    element.style.fontSize = `${state.arabicFontSize}px`;
  });
}

/* =========================================================
   DAILY VERSE
   ========================================================= */

async function loadDailyAyah() {
  try {
    /*
      The /quran/{edition} endpoint returns an array of Surahs.
      Each Surah contains its own ayahs array; it does not return
      one top-level ayahs array. Flatten the Surahs and attach
      their identifying information to each ayah.
    */

    const quranData = await fetchJSON(`${API_BASE}/quran/en.sahih`);

    let allAyahs = [];

    if (Array.isArray(quranData?.surahs)) {
      allAyahs = quranData.surahs.flatMap(surah =>
        (Array.isArray(surah.ayahs) ? surah.ayahs : []).map(ayah => ({
          ...ayah,
          surah: {
            number: surah.number,
            englishName: surah.englishName,
            name: surah.name
          }
        }))
      );
    } else if (Array.isArray(quranData?.ayahs)) {
      // Fallback in case the API response format changes.
      allAyahs = quranData.ayahs;
    }

    if (!allAyahs.length) {
      throw new Error("The Qur'an API returned no verses.");
    }

    const daysSinceEpoch = Math.floor(Date.now() / 86400000);
    const selected = allAyahs[daysSinceEpoch % allAyahs.length];

    if (
      !selected ||
      !selected.number ||
      !selected.numberInSurah ||
      !selected.surah?.number ||
      !selected.text
    ) {
      throw new Error("The selected verse is missing required information.");
    }

    state.dailyAyah = selected;

    const arabicData = await fetchJSON(
      `${API_BASE}/ayah/${selected.number}/quran-uthmani`
    );

    if (!arabicData?.text) {
      throw new Error("Arabic text could not be loaded.");
    }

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
    console.error("Daily verse loading error:", error);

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
      '<p class="empty-bookmarks">You have no bookmarks yet.</p>';
    return;
  }

  const items = await Promise.all(
    state.bookmarks.map(async bookmark => {
      const info = await getAyahForBookmark(bookmark);

      if (!info) return "";

      return `
        <div class="bookmark-item">
          <div>
            <strong>${escapeHTML(info.surahName)}</strong>
            <small>Ayah ${bookmark.ayah_number}</small>
          </div>

          <div class="bookmark-actions">
            <button
              type="button"
              data-open-bookmark="${bookmark.surah_number}"
              data-open-ayah="${bookmark.ayah_number}"
            >Open</button>

            <button
              type="button"
              data-remove-bookmark="${bookmark.surah_number}"
              data-remove-ayah="${bookmark.ayah_number}"
            >Remove</button>
          </div>
        </div>
      `;
    })
  );

  $("bookmarksList").innerHTML = items.join("");

  document.querySelectorAll("[data-open-bookmark]").forEach(button => {
    button.addEventListener("click", () => {
      const surah = Number(button.dataset.openBookmark);
      const ayah = Number(button.dataset.openAyah);

      closeBookmarksModal();

      loadSurah(surah).then(() => {
        document.getElementById(`ayah-${ayah}`)?.scrollIntoView({
          behavior: "smooth",
          block: "center"
        });
      });
    });
  });

  document.querySelectorAll("[data-remove-bookmark]").forEach(button => {
    button.addEventListener("click", () => {
      toggleBookmark(
        Number(button.dataset.removeBookmark),
        Number(button.dataset.removeAyah)
      );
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
   AUDIO
   ========================================================= */

function setupAudio() {
  state.audio.addEventListener("ended", () => {
    if (state.repeatAyah && state.currentAudio) {
      state.audio.currentTime = 0;
      state.audio.play();
      return;
    }

    if (state.currentAudioType === "surah") {
      return;
    }

    const nextIndex = state.currentAyahIndex + 1;

    if (nextIndex < state.arabicVerses.length) {
      playAyah(state.selectedSurah, nextIndex + 1);
    }
  });

  state.audio.addEventListener("timeupdate", () => {
    if (!state.audio.duration) return;

    const progress =
      (state.audio.currentTime / state.audio.duration) * 100;

    $("audioProgress").style.width = `${progress}%`;

    $("audioCurrentTime").textContent =
      formatTime(state.audio.currentTime);

    $("audioDuration").textContent =
      formatTime(state.audio.duration);
  });
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "0:00";

  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);

  return `${minutes}:${String(remaining).padStart(2, "0")}`;
}

function showAudioDock(title) {
  $("audioDock").hidden = false;
  $("audioTitle").textContent = title;
}

async function playAyah(surahNumber, ayahNumber) {
  const surah = state.surahs.find(
    item => item.number === surahNumber
  );

  const ayah = state.arabicVerses.find(
    item => item.numberInSurah === ayahNumber
  );

  const globalAyah = ayah?.number;

  if (!globalAyah) {
    console.error("Could not find the requested verse.");
    return;
  }

  const audioURL =
    `${AUDIO_BASE}/${AUDIO_AYAH_QUALITY}/${RECITER}/${globalAyah}.mp3`;

  state.currentAudio = globalAyah;
  state.currentAudioType = "ayah";
  state.currentAyahIndex = ayahNumber - 1;

  state.audio.src = audioURL;

  showAudioDock(
    `${surah?.englishName || "Qur'an"} · Ayah ${ayahNumber}`
  );

  try {
    await state.audio.play();
    $("audioPlayPause").textContent = "Ⅱ";
  } catch (error) {
    console.error("Audio playback error:", error);
  }
}

async function playFullSurah(surahNumber) {
  const surah = state.surahs.find(
    item => item.number === surahNumber
  );

  const audioURL =
    `https://cdn.islamic.network/quran/audio-surah/128/${RECITER}/${surahNumber}.mp3`;

  state.currentAudio = surahNumber;
  state.currentAudioType = "surah";
  state.currentSurahAudio = surahNumber;

  state.audio.src = audioURL;

  showAudioDock(`${surah?.englishName || "Surah"} · Full Surah`);

  try {
    await state.audio.play();
    $("audioPlayPause").textContent = "Ⅱ";
  } catch (error) {
    console.error("Surah audio playback error:", error);
  }
}

function setupAudioControls() {
  $("audioPlayPause").addEventListener("click", () => {
    if (state.audio.paused) {
      state.audio.play();
      $("audioPlayPause").textContent = "Ⅱ";
    } else {
      state.audio.pause();
      $("audioPlayPause").textContent = "▶";
    }
  });

  $("audioClose").addEventListener("click", () => {
    state.audio.pause();
    state.audio.src = "";
    $("audioDock").hidden = true;
  });

  $("audioSeek").addEventListener("click", event => {
    if (!state.audio.duration) return;

    const rect = event.currentTarget.getBoundingClientRect();
    const position = (event.clientX - rect.left) / rect.width;

    state.audio.currentTime = position * state.audio.duration;
  });
}

/* =========================================================
   READING PROGRESS
   ========================================================= */

function getDailyGoal() {
  const value = Number(localStorage.getItem(STORAGE.goal) || 10);

  return Math.min(
    500,
    Math.max(1, Number.isFinite(value) ? value : 10)
  );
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

async function recordReading() {
  if (state.user && supabaseClient) {
    const date = todayKey();

    const { data, error } = await supabaseClient
      .from("reading_activity")
      .select("id,ayah_count")
      .eq("user_id", state.user.id)
      .eq("reading_date", date)
      .maybeSingle();

    if (error) {
      console.error("Reading activity error:", error);
      return;
    }

    if (data) {
      const { error: updateError } = await supabaseClient
        .from("reading_activity")
        .update({
          ayah_count: data.ayah_count + 1
        })
        .eq("id", data.id);

      if (updateError) console.error(updateError);

    } else {
      const { error: insertError } = await supabaseClient
        .from("reading_activity")
        .insert({
          user_id: state.user.id,
          reading_date: date,
          ayah_count: 1
        });

      if (insertError) console.error(insertError);
    }

  } else {
    const activity = getLocalJSON(STORAGE.activity, {});
    const date = todayKey();

    activity[date] = (activity[date] || 0) + 1;

    setLocalJSON(STORAGE.activity, activity);
  }

  updateProgressUI();
}

async function updateProgressUI() {
  const goal = getDailyGoal();

  $("dailyGoal").value = goal;

  let completed = 0;

  if (state.user && supabaseClient) {
    const { data, error } = await supabaseClient
      .from("reading_activity")
      .select("ayah_count")
      .eq("user_id", state.user.id)
      .eq("reading_date", todayKey())
      .maybeSingle();

    if (!error && data) {
      completed = data.ayah_count;
    }

  } else {
    const activity = getLocalJSON(STORAGE.activity, {});
    completed = activity[todayKey()] || 0;
  }

  const percentage = Math.min(
    100,
    Math.round((completed / goal) * 100)
  );

  $("progressCount").textContent = `${completed} / ${goal}`;
  $("progressBar").style.width = `${percentage}%`;
  $("progressPercentage").textContent = `${percentage}%`;

  $("goalStatus").textContent =
    percentage >= 100
      ? "Daily reading goal completed!"
      : "Keep going!";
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
    $("authMessage").textContent =
      error.message || "Authentication failed.";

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
    updateAuthUI();
    return;
  }

  supabaseClient.auth.getSession().then(async ({ data }) => {
    state.user = data.session?.user || null;

    updateAuthUI();

    if (state.user) {
      await loadUserData();
    } else {
      loadLocalBookmarks();
      renderVerses();
      renderBookmarks();
      updateProgressUI();
    }
  });

  supabaseClient.auth.onAuthStateChange(async (_event, session) => {
    state.user = session?.user || null;

    updateAuthUI();

    if (state.user) {
      await loadUserData();
    } else {
      loadLocalBookmarks();
      renderVerses();
      renderBookmarks();
      updateProgressUI();
    }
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

  if ($("playSurah")) {
    $("playSurah").addEventListener("click", () => {
      playFullSurah(state.selectedSurah);
    });
  }

  setupAudioControls();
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
