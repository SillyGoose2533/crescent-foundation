// ==========================================
// THE CRESCENT FOUNDATION
// ==========================================

// Supabase connection
// Only use the publishable key in browser code.
// Never put a service-role or secret key here.

const SUPABASE_URL =
  "https://igvhbhmuzlrcxcjuugpy.supabase.co";

const SUPABASE_PUBLISHABLE_KEY =
  "sb_publishable_jG0iqS7LhdTl3cpwaaIgzA_t7PmyXnC";

const API_BASE = "https://api.alquran.cloud/v1";

const AUDIO_BASE =
  "https://cdn.islamic.network/quran/audio-surah/128";

const AYAH_AUDIO_BASE =
  "https://cdn.islamic.network/quran/audio/128";

const db = window.supabase
  ? window.supabase.createClient(
      SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY
    )
  : null;

const el = (id) => document.getElementById(id);

const state = {
  surahs: [],
  currentSurah: 1,
  currentVerses: [],
  allVerses: [],

  selectedReciter: "ar.alafasy",

  currentAyahIndex: -1,
  repeatAyah: false,

  authMode: "login",
  user: null,

  bookmarks: [],
  readingDays: [],

  dailyAyah: null,

  dailyGoal: Number(
    localStorage.getItem("crescent_daily_goal") || 5
  ),

  todayCount: 0
};

const quranAudio = el("quranAudio");
const ayahAudio = el("ayahAudio");


// ==========================================
// GENERAL HELPERS
// ==========================================

function setText(id, value) {
  const element = el(id);

  if (element) {
    element.textContent = value;
  }
}

function show(id, visible) {
  const element = el(id);

  if (element) {
    element.classList.toggle("hidden", !visible);
  }
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) {
    return "0:00";
  }

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);

  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();

  const month = String(date.getMonth() + 1).padStart(2, "0");

  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    return {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    }[character];
  });
}

function getLocalData(key, fallback) {
  try {
    return JSON.parse(
      localStorage.getItem(key) || JSON.stringify(fallback)
    );
  } catch {
    return fallback;
  }
}

function setLocalData(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}


// ==========================================
// BISMILLAH HANDLING
// ==========================================

function normalizeArabic(text) {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ـ/g, "")
    .replace(/[ٱأإآ]/g, "ا")
    .replace(/[^\u0621-\u064A]/g, "");
}

function removeLeadingBismillah(text) {
  const target = normalizeArabic(
    "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ"
  );

  const characters = Array.from(text);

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

  let remaining = text.slice(cutPosition);

  remaining = remaining.replace(
    /^[\s\u0640\u064B-\u065F\u0670\u06D6-\u06ED۞۝]+/u,
    ""
  );

  return remaining.trim() ? remaining : text;
}

function setBismillahVisibility(number) {
  // Al-Fatihah contains the Bismillah as its first ayah.
  // At-Tawbah does not begin with a Bismillah.

  el("bismillah").classList.toggle(
    "visible",
    number !== 1 && number !== 9
  );
}


// ==========================================
// SURAH INFORMATION
// ==========================================

function getSurah(number) {
  return state.surahs.find(
    (surah) => surah.number === Number(number)
  );
}

function globalAyahNumber(surahNumber, ayahNumber) {
  const surah = getSurah(surahNumber);

  if (!surah) {
    return Number(ayahNumber);
  }

  return surah.ayahsBefore + Number(ayahNumber);
}

function updateAudioTitle() {
  const surah = getSurah(state.currentSurah);

  setText(
    "audioSurahName",
    surah
      ? `Surah ${surah.englishName}`
      : "Qur'an Recitation"
  );
}


// ==========================================
// STOPPING AUDIO
// ==========================================

function stopAyahAudio() {
  ayahAudio.pause();

  ayahAudio.currentTime = 0;

  state.currentAyahIndex = -1;

  document
    .querySelectorAll(".ayah-play-button")
    .forEach((button) => {
      button.textContent = "▶ Listen";
    });
}

function stopFullAudio() {
  quranAudio.pause();

  setText("playAudio", "▶");

  setText("audioStatus", "Paused");
}


// ==========================================
// LOAD ALL 114 SURAHS
// ==========================================

async function loadSurahList() {
  try {
    const response = await fetch(
      `${API_BASE}/surah`
    );

    if (!response.ok) {
      throw new Error("Unable to load Surahs.");
    }

    const data = await response.json();

    let ayahsBefore = 0;

    state.surahs = data.data.map((surah) => {
      const updatedSurah = {
        ...surah,
        ayahsBefore
      };

      ayahsBefore += surah.numberOfAyahs;

      return updatedSurah;
    });

    const select = el("surahSelect");

    select.innerHTML = "";

    state.surahs.forEach((surah) => {
      const option = document.createElement("option");

      option.value = surah.number;

      option.textContent =
        `${surah.number}. ${surah.englishName} (${surah.name})`;

      select.appendChild(option);
    });

    await loadSurah(1);

  } catch (error) {
    console.error(error);

    show("loadingMessage", false);

    show("errorMessage", true);
  }
}


// ==========================================
// LOAD A SURAH
// ==========================================

async function loadSurah(number) {
  number = Number(number);

  if (!number || number < 1 || number > 114) {
    return;
  }

  state.currentSurah = number;

  stopAyahAudio();

  stopFullAudio();

  setBismillahVisibility(number);

  setText("surahName", "Loading...");

  setText(
    "surahDetails",
    "Please wait while this Surah loads."
  );

  show("loadingMessage", true);

  show("errorMessage", false);

  el("versesContainer").innerHTML = "";

  el("surahSelect").value = String(number);

  try {
    const response = await fetch(
      `${API_BASE}/surah/${number}/editions/quran-uthmani,en.sahih`
    );

    if (!response.ok) {
      throw new Error("Unable to load this Surah.");
    }

    const data = await response.json();

    const arabicVerses = data.data[0].ayahs;

    const englishVerses = data.data[1].ayahs;

    const surah = getSurah(number);

    const verses = arabicVerses.map((ayah, index) => {
      let arabicText = ayah.text;

      // Remove the Bismillah from the first ayah of Surahs
      // that have a separate Bismillah displayed above them.

      if (
        number !== 1 &&
        number !== 9 &&
        ayah.numberInSurah === 1
      ) {
        arabicText = removeLeadingBismillah(arabicText);
      }

      return {
        numberInSurah: ayah.numberInSurah,
        globalNumber: ayah.number,
        arabic: arabicText,
        english: englishVerses[index].text
      };
    });

    setText(
      "surahName",
      `${surah.englishName} — ${surah.name}`
    );

    setText(
      "surahDetails",
      `${surah.englishNameTranslation} • ${surah.numberOfAyahs} ayahs • ${surah.revelationType}`
    );

    setText("audioStatus", "Ready");

    updateAudioTitle();

    state.allVerses = verses;

    renderVerses(verses);

    show("loadingMessage", false);

    el("searchInput").value = "";

  } catch (error) {
    console.error(error);

    show("loadingMessage", false);

    show("errorMessage", true);
  }
}


// ==========================================
// RENDER AYAH CARDS
// ==========================================

function renderVerses(verses) {
  const container = el("versesContainer");

  container.innerHTML = "";

  state.currentVerses = verses;

  show("noResults", verses.length === 0);

  verses.forEach((verse) => {
    const card = document.createElement("article");

    card.className = "verse-card";

    card.innerHTML = `
      <div class="verse-top-row">

        <span class="verse-number">
          ${verse.numberInSurah}
        </span>

        <div class="ayah-buttons">

          <button
            class="ayah-play-button"
            type="button"
            data-global="${verse.globalNumber}"
            data-local="${verse.numberInSurah}"
          >
            ▶ Listen
          </button>

          <button
            class="mark-read-button"
            type="button"
            data-surah="${state.currentSurah}"
            data-ayah="${verse.numberInSurah}"
          >
            ✓ Mark read
          </button>

        </div>
      </div>

      <p class="arabic-text" lang="ar" dir="rtl">
        ${escapeHtml(verse.arabic)}
      </p>

      <p class="english-text">
        ${escapeHtml(verse.english)}
      </p>
    `;

    container.appendChild(card);
  });

  container
    .querySelectorAll(".ayah-play-button")
    .forEach((button) => {
      button.addEventListener("click", () => {
        playAyah(
          Number(button.dataset.global),
          Number(button.dataset.local)
        );
      });
    });

  container
    .querySelectorAll(".mark-read-button")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        await recordReading();

        button.textContent = "✓ Read";

        button.classList.add("marked");

        button.disabled = true;
      });
    });
}


// ==========================================
// SEARCH VERSES
// ==========================================

function filterVerses() {
  const query = el("searchInput")
    .value
    .trim()
    .toLowerCase();

  const filtered = state.allVerses.filter((verse) => {
    return (
      verse.english.toLowerCase().includes(query) ||
      verse.arabic.includes(query)
    );
  });

  renderVerses(filtered);
}


// ==========================================
// FULL-SURAH AUDIO
// ==========================================

function fullSurahUrl(number) {
  return `${AUDIO_BASE}/${state.selectedReciter}/${number}.mp3`;
}

async function playFullSurah() {
  stopAyahAudio();

  if (
    quranAudio.paused &&
    quranAudio.src &&
    quranAudio.currentTime > 0
  ) {
    quranAudio.play().catch(() => {
      setText("audioStatus", "Playback unavailable");
    });

    return;
  }

  quranAudio.src = fullSurahUrl(state.currentSurah);

  quranAudio.load();

  quranAudio.play().catch(() => {
    setText("audioStatus", "Unable to play audio");
  });
}


// ==========================================
// INDIVIDUAL AYAH AUDIO
// ==========================================

function playAyah(globalNumber, localNumber) {
  stopFullAudio();

  if (
    state.currentAyahIndex === globalNumber &&
    !ayahAudio.paused
  ) {
    ayahAudio.pause();

    return;
  }

  state.currentAyahIndex = globalNumber;

  document
    .querySelectorAll(".ayah-play-button")
    .forEach((button) => {
      button.textContent = "▶ Listen";
    });

  const button = [
    ...document.querySelectorAll(".ayah-play-button")
  ].find((item) => {
    return Number(item.dataset.global) === globalNumber;
  });

  if (button) {
    button.textContent = "Ⅱ Pause";
  }

  ayahAudio.src =
    `${AYAH_AUDIO_BASE}/${state.selectedReciter}/${globalNumber}.mp3`;

  ayahAudio.load();

  ayahAudio.play().catch((error) => {
    console.error(error);

    if (button) {
      button.textContent = "▶ Listen";
    }
  });

  setText(
    "audioStatus",
    `Playing ayah ${localNumber}`
  );
}


// ==========================================
// AUTOMATIC NEXT AYAH
// ==========================================

function playNextAyah() {
  if (state.repeatAyah) {
    ayahAudio.currentTime = 0;

    ayahAudio.play().catch(() => {});

    return;
  }

  const nextGlobal = state.currentAyahIndex + 1;

  const nextSurah = state.surahs.find((surah) => {
    return (
      nextGlobal > surah.ayahsBefore &&
      nextGlobal <= surah.ayahsBefore + surah.numberOfAyahs
    );
  });

  if (!nextSurah) {
    return;
  }

  const localNumber =
    nextGlobal - nextSurah.ayahsBefore;

  if (nextSurah.number !== state.currentSurah) {
    loadSurah(nextSurah.number).then(() => {
      playAyah(nextGlobal, localNumber);
    });
  } else {
    playAyah(nextGlobal, localNumber);
  }
}


// ==========================================
// DAILY AYAH
// ==========================================

async function loadDailyAyah() {
  try {
    const now = new Date();

    const dayNumber = Math.floor(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate()
      ) / 86400000
    );

    // Selects a repeatable ayah based on the calendar day.

    const ayahNumber = (dayNumber % 6236) + 1;

    const response = await fetch(
      `${API_BASE}/ayah/${ayahNumber}/editions/quran-uthmani,en.sahih`
    );

    if (!response.ok) {
      throw new Error("Unable to load daily ayah.");
    }

    const data = await response.json();

    const arabic = data.data[0];

    const english = data.data[1];

    state.dailyAyah = {
      globalNumber: ayahNumber,
      surah: arabic.surah.number,
      ayah: arabic.numberInSurah
    };

    setText("dailyArabic", arabic.text);

    setText("dailyTranslation", english.text);

    setText(
      "dailyReference",
      `${arabic.surah.englishName} ${arabic.surah.number}:${arabic.numberInSurah}`
    );

    updateDailyBookmarkButton();

  } catch (error) {
    console.error(error);

    setText(
      "dailyArabic",
      "Unable to load today's ayah."
    );

    setText(
      "dailyTranslation",
      "Please check your internet connection and refresh the page."
    );
  }
}


// ==========================================
// DAILY GOAL AND READING STREAK
// ==========================================

function updateProgressDisplay() {
  const today = localDateKey();

  const todayRecord = state.readingDays.find((item) => {
    return (
      (item.reading_date || item.date) === today
    );
  });

  state.todayCount = todayRecord
    ? Number(todayRecord.ayah_count || 0)
    : 0;

  setText("todayRead", state.todayCount);

  setText("goalDisplay", state.dailyGoal);

  const percentage = Math.min(
    100,
    (state.todayCount / Math.max(1, state.dailyGoal)) * 100
  );

  el("goalProgress").style.width = `${percentage}%`;

  setText("bookmarkCount", state.bookmarks.length);

  // Calculate the consecutive-day streak.

  const dates = new Set(
    state.readingDays.map((item) => {
      return item.reading_date || item.date;
    })
  );

  let streak = 0;

  const cursor = new Date();

  if (!dates.has(today)) {
    cursor.setDate(cursor.getDate() - 1);
  }

  while (dates.has(localDateKey(cursor))) {
    streak++;

    cursor.setDate(cursor.getDate() - 1);
  }

  setText("streakCount", streak);
}

async function recordReading() {
  const today = localDateKey();

  if (!state.user) {
    // Save progress locally when the visitor is not logged in.

    const days = getLocalData(
      "crescent_reading_days",
      []
    );

    const existing = days.find((item) => {
      return item.date === today;
    });

    if (existing) {
      existing.ayah_count += 1;
    } else {
      days.push({
        date: today,
        ayah_count: 1
      });
    }

    setLocalData("crescent_reading_days", days);

    state.readingDays = days;

  } else {
    // Save progress to Supabase for signed-in users.

    const existing = state.readingDays.find((item) => {
      return item.reading_date === today;
    });

    const newCount =
      Number(existing?.ayah_count || 0) + 1;

    const { error } = await db
      .from("reading_activity")
      .upsert(
        {
          user_id: state.user.id,
          reading_date: today,
          ayah_count: newCount
        },
        {
          onConflict: "user_id,reading_date"
        }
      );

    if (error) {
      console.error(error);
      return;
    }

    const index = state.readingDays.findIndex((item) => {
      return item.reading_date === today;
    });

    if (index >= 0) {
      state.readingDays[index].ayah_count = newCount;
    } else {
      state.readingDays.push({
        reading_date: today,
        ayah_count: newCount
      });
    }
  }

  updateProgressDisplay();
}

async function saveDailyGoal() {
  const value = Math.max(
    1,
    Math.min(200, Number(el("goalInput").value) || 5)
  );

  state.dailyGoal = value;

  localStorage.setItem(
    "crescent_daily_goal",
    String(value)
  );

  if (state.user) {
    const { error } = await db
      .from("profiles")
      .upsert({
        id: state.user.id,
        daily_goal: value
      });

    if (error) {
      console.error(error);
      setText("authMessage", "Unable to save your goal.");
    }
  }

  updateProgressDisplay();
}


// ==========================================
// BOOKMARKS
// ==========================================

async function toggleBookmark(surahNumber, ayahNumber) {
  const existing = state.bookmarks.find((item) => {
    return (
      Number(item.surah_number) === Number(surahNumber) &&
      Number(item.ayah_number) === Number(ayahNumber)
    );
  });

  if (existing) {
    if (state.user) {
      const { error } = await db
        .from("bookmarks")
        .delete()
        .eq("id", existing.id);

      if (error) {
        console.error(error);
        return;
      }
    }

    state.bookmarks = state.bookmarks.filter(
      (item) => item !== existing
    );

  } else {
    const bookmark = {
      surah_number: Number(surahNumber),
      ayah_number: Number(ayahNumber)
    };

    if (state.user) {
      const { data, error } = await db
        .from("bookmarks")
        .insert({
          ...bookmark,
          user_id: state.user.id
        })
        .select()
        .single();

      if (error) {
        console.error(error);
        return;
      }

      state.bookmarks.unshift(data);

    } else {
      state.bookmarks.unshift(bookmark);

      setLocalData(
        "crescent_bookmarks",
        state.bookmarks
      );
    }
  }

  updateProgressDisplay();

  renderBookmarks();

  updateDailyBookmarkButton();
}

function updateDailyBookmarkButton() {
  if (!state.dailyAyah) {
    return;
  }

  const saved = state.bookmarks.some((item) => {
    return (
      Number(item.surah_number) === state.dailyAyah.surah &&
      Number(item.ayah_number) === state.dailyAyah.ayah
    );
  });

  setText(
    "dailyBookmark",
    saved ? "★ Bookmarked" : "☆ Bookmark"
  );
}

function renderBookmarks() {
  const list = el("bookmarksList");

  list.innerHTML = "";

  if (state.bookmarks.length === 0) {
    list.textContent = "You haven't saved any ayahs yet.";
    return;
  }

  state.bookmarks.forEach((item) => {
    const surah = getSurah(item.surah_number);

    const row = document.createElement("div");

    row.className = "bookmark-row";

    const label = document.createElement("span");

    label.textContent =
      `${surah ? surah.englishName : "Surah " + item.surah_number} — Ayah ${item.ayah_number}`;

    const actions = document.createElement("div");

    const openButton = document.createElement("button");

    openButton.className = "text-button";

    openButton.textContent = "Open";

    openButton.addEventListener("click", async () => {
      await loadSurah(Number(item.surah_number));

      document
        .getElementById("quran")
        .scrollIntoView({ behavior: "smooth" });
    });

    const removeButton = document.createElement("button");

    removeButton.className = "text-button";

    removeButton.textContent = "Remove";

    removeButton.addEventListener("click", () => {
      toggleBookmark(
        item.surah_number,
        item.ayah_number
      );
    });

    actions.append(openButton, removeButton);

    row.append(label, actions);

    list.appendChild(row);
  });
}


// ==========================================
// LOAD ACCOUNT DATA
// ==========================================

async function loadUserData() {
  if (!state.user) {
    state.bookmarks = getLocalData(
      "crescent_bookmarks",
      []
    );

    state.readingDays = getLocalData(
      "crescent_reading_days",
      []
    );

    updateProgressDisplay();

    renderBookmarks();

    return;
  }

  const [
    bookmarkResult,
    activityResult,
    profileResult
  ] = await Promise.all([
    db
      .from("bookmarks")
      .select("id,surah_number,ayah_number,created_at")
      .order("created_at", { ascending: false }),

    db
      .from("reading_activity")
      .select("reading_date,ayah_count"),

    db
      .from("profiles")
      .select("daily_goal")
      .eq("id", state.user.id)
      .maybeSingle()
  ]);

  if (bookmarkResult.error) {
    console.error(bookmarkResult.error);
  }

  if (activityResult.error) {
    console.error(activityResult.error);
  }

  if (profileResult.error) {
    console.error(profileResult.error);
  }

  state.bookmarks = bookmarkResult.data || [];

  state.readingDays = activityResult.data || [];

  if (profileResult.data?.daily_goal) {
    state.dailyGoal = profileResult.data.daily_goal;
  }

  el("goalInput").value = state.dailyGoal;

  updateProgressDisplay();

  renderBookmarks();
}


// ==========================================
// ACCOUNT AUTHENTICATION
// ==========================================

function setAuthMode(mode) {
  state.authMode = mode;

  el("loginTab").classList.toggle(
    "active",
    mode === "login"
  );

  el("signupTab").classList.toggle(
    "active",
    mode === "signup"
  );

  setText(
    "authSubmit",
    mode === "login" ? "Log in" : "Create account"
  );

  el("passwordInput").autocomplete =
    mode === "login"
      ? "current-password"
      : "new-password";

  setText("authMessage", "");
}

async function handleAuthSubmit(event) {
  event.preventDefault();

  if (!db) {
    setText(
      "authMessage",
      "Supabase could not initialize. Check your connection settings."
    );

    return;
  }

  const email = el("emailInput").value.trim();

  const password = el("passwordInput").value;

  setText("authMessage", "Please wait...");

  let result;

  if (state.authMode === "signup") {
    result = await db.auth.signUp({
      email,
      password
    });

    if (!result.error) {
      setText(
        "authMessage",
        "Account created. Check your email if confirmation is enabled."
      );
    }

  } else {
    result = await db.auth.signInWithPassword({
      email,
      password
    });
  }

  if (result.error) {
    setText("authMessage", result.error.message);
  } else if (state.authMode === "login") {
    setText("authMessage", "Signed in successfully.");
  }
}

async function resetPassword() {
  if (!db) {
    setText("authMessage", "Supabase is not configured.");
    return;
  }

  const email = el("emailInput").value.trim();

  if (!email) {
    setText(
      "authMessage",
      "Enter your email address first."
    );

    return;
  }

  const { error } = await db.auth.resetPasswordForEmail(
    email,
    {
      redirectTo: window.location.origin
    }
  );

  setText(
    "authMessage",
    error
      ? error.message
      : "Password reset email sent, if that address has an account."
  );
}

async function updateAuthUI(user) {
  state.user = user;

  show("authPanel", !user);

  show("signedInPanel", Boolean(user));

  if (user) {
    setText(
      "signedInEmail",
      user.email || "Signed in"
    );
  }

  await loadUserData();

  updateDailyBookmarkButton();
}


// ==========================================
// EVENT LISTENERS
// ==========================================

function bindEvents() {
  el("surahSelect").addEventListener("change", (event) => {
    loadSurah(event.target.value);
  });

  el("searchInput").addEventListener("input", filterVerses);

  // Full-Surah playback

  el("playAudio").addEventListener("click", () => {
    if (quranAudio.paused) {
      playFullSurah();
    } else {
      stopFullAudio();
    }
  });

  el("previousAudio").addEventListener("click", () => {
    loadSurah(Math.max(1, state.currentSurah - 1));
  });

  el("nextAudio").addEventListener("click", () => {
    loadSurah(Math.min(114, state.currentSurah + 1));
  });

  el("reciterSelect").addEventListener("change", (event) => {
    state.selectedReciter = event.target.value;

    if (!quranAudio.paused) {
      playFullSurah();
    }
  });

  // Audio progress

  el("audioSeek").addEventListener("input", (event) => {
    if (
      Number.isFinite(quranAudio.duration) &&
      quranAudio.duration > 0
    ) {
      quranAudio.currentTime =
        (Number(event.target.value) / 100) *
        quranAudio.duration;
    }
  });

  quranAudio.addEventListener("play", () => {
    setText("playAudio", "Ⅱ");
    setText("audioStatus", "Playing");
  });

  quranAudio.addEventListener("pause", () => {
    setText("playAudio", "▶");

    if (!quranAudio.ended) {
      setText("audioStatus", "Paused");
    }
  });

  quranAudio.addEventListener("timeupdate", () => {
    setText(
      "audioCurrentTime",
      formatTime(quranAudio.currentTime)
    );

    if (
      Number.isFinite(quranAudio.duration) &&
      quranAudio.duration > 0
    ) {
      el("audioSeek").value =
        (quranAudio.currentTime / quranAudio.duration) * 100;
    }
  });

  quranAudio.addEventListener("loadedmetadata", () => {
    setText(
      "audioDuration",
      formatTime(quranAudio.duration)
    );
  });

  quranAudio.addEventListener("ended", () => {
    setText("playAudio", "▶");
    setText("audioStatus", "Finished");
  });

  // Individual ayah audio

  ayahAudio.addEventListener("play", () => {
    const button = [
      ...document.querySelectorAll(".ayah-play-button")
    ].find((item) => {
      return Number(item.dataset.global) === state.currentAyahIndex;
    });

    if (button) {
      button.textContent = "Ⅱ Pause";
    }
  });

  ayahAudio.addEventListener("pause", () => {
    const button = [
      ...document.querySelectorAll(".ayah-play-button")
    ].find((item) => {
      return Number(item.dataset.global) === state.currentAyahIndex;
    });

    if (button) {
      button.textContent = "▶ Listen";
    }
  });

  ayahAudio.addEventListener("ended", () => {
    playNextAyah();
  });

  // Daily ayah audio

  el("dailyPlay").addEventListener("click", () => {
    if (!state.dailyAyah) {
      return;
    }

    stopFullAudio();

    stopAyahAudio();

    const globalNumber = state.dailyAyah.globalNumber;

    state.currentAyahIndex = globalNumber;

    ayahAudio.src =
      `${AYAH_AUDIO_BASE}/${state.selectedReciter}/${globalNumber}.mp3`;

    ayahAudio.load();

    ayahAudio.play().catch(() => {
      setText(
        "dailyStatus",
        "Unable to play this recitation."
      );
    });

    setText("dailyStatus", "Playing today's ayah...");
  });

  // Daily bookmark

  el("dailyBookmark").addEventListener("click", () => {
    if (state.dailyAyah) {
      toggleBookmark(
        state.dailyAyah.surah,
        state.dailyAyah.ayah
      );
    }
  });

  // Daily goals

  el("saveGoal").addEventListener("click", saveDailyGoal);

  // Bookmark panel

  el("showBookmarks").addEventListener("click", () => {
    renderBookmarks();

    show("bookmarksPanel", true);
  });

  el("closeBookmarks").addEventListener("click", () => {
    show("bookmarksPanel", false);
  });

  // Account tabs

  el("loginTab").addEventListener("click", () => {
    setAuthMode("login");
  });

  el("signupTab").addEventListener("click", () => {
    setAuthMode("signup");
  });

  // Authentication

  el("authForm").addEventListener(
    "submit",
    handleAuthSubmit
  );

  el("resetPassword").addEventListener(
    "click",
    resetPassword
  );

  el("logoutButton").addEventListener("click", async () => {
    if (db) {
      const { error } = await db.auth.signOut();

      if (error) {
        setText("authMessage", error.message);
      }
    }
  });
}


// ==========================================
// INITIALIZE WEBSITE
// ==========================================

async function initialize() {
  bindEvents();

  el("goalInput").value = state.dailyGoal;

  setText("goalDisplay", state.dailyGoal);

  await loadDailyAyah();

  await loadSurahList();

  if (!db) {
    setText(
      "authMessage",
      "Supabase could not initialize. Check your connection settings."
    );

    await updateAuthUI(null);

    return;
  }

  const { data, error } = await db.auth.getSession();

  if (error) {
    console.error(error);
  }

  await updateAuthUI(
    data.session?.user || null
  );

  db.auth.onAuthStateChange((_event, session) => {
    // Defer database work until after the auth callback.

    setTimeout(() => {
      updateAuthUI(session?.user || null);
    }, 0);
  });
}

initialize();