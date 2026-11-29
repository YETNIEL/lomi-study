/**
 * Flashcards + Notes page — decks, cards, SM-2 study mode, Markdown
 * notes with search, and CSV/JSON import/export.
 *
 * Offline-first: decks, cards and notes live in Dexie first and are
 * queued via the sync queue; the server is contacted when online. A
 * conflict reported by POST /api/v1/sync/push means the server version
 * wins — the items kept from the server are listed under the sync
 * notice. Failed syncs stay queued with a visible retry state.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import {
  db,
  enqueueSync,
  getStoredConflicts,
  pendingSyncCount,
  processSyncQueue,
} from "../../lib/db";
import { useLanguage } from "../../lib/i18n";
import "./flashcards.css";
import {
  createCard,
  createDeck,
  createNote,
  deleteCard,
  deleteDeck,
  deleteNote,
  exportCards,
  importCards,
  listCards,
  listDecks,
  listDueCards,
  listNotes,
  reviewCard,
  updateCard,
  updateNote,
} from "./flashcardsApi";
import { renderMarkdown } from "./markdown";
import { STUDY_GRADES, reviewSm2 } from "./sm2";
import type {
  CardInput,
  CardPublic,
  DeckInput,
  DeckPublic,
  ImportResult,
  NoteInput,
  NotePublic,
} from "./types";
import { SkeletonList } from "../../components/Skeleton";

const inputClass =
  "min-h-[44px] w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-2 focus:outline-slate-900";
const buttonClass =
  "min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 focus:outline-2 focus:outline-offset-2 focus:outline-slate-900 disabled:opacity-50";
const secondaryButtonClass =
  "min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-slate-400 focus:outline-2 focus:outline-offset-2 focus:outline-slate-900 disabled:opacity-50";

function parseTags(value: string): string[] {
  return value
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
}

type LocalDeck = DeckPublic & { pendingSync: boolean };
type LocalCard = CardPublic & { pendingSync: boolean };
type LocalNote = NotePublic & { pendingSync: boolean };

function splitTagsInput(value: string): string[] {
  return parseTags(value);
}

export function FlashcardsPage() {
  const { t } = useLanguage();
  const { user, isLoading: authLoading } = useAuth();
  const [tab, setTab] = useState<"decks" | "study" | "notes">("decks");
  const [decks, setDecks] = useState<LocalDeck[]>([]);
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [cards, setCards] = useState<LocalCard[]>([]);
  const [notes, setNotes] = useState<LocalNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [search, setSearch] = useState("");

  // Deck form
  const [deckName, setDeckName] = useState("");
  const [deckDescription, setDeckDescription] = useState("");
  const [deckTags, setDeckTags] = useState("");
  // Card form
  const [cardFront, setCardFront] = useState("");
  const [cardBack, setCardBack] = useState("");
  const [cardImageUrl, setCardImageUrl] = useState("");
  const [cardTags, setCardTags] = useState("");
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  // Study mode
  const [dueCards, setDueCards] = useState<CardPublic[]>([]);
  const [studyIndex, setStudyIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [studyDone, setStudyDone] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [againCount, setAgainCount] = useState(0);
  const [studyLoading, setStudyLoading] = useState(false);
  const [hasStartedStudy, setHasStartedStudy] = useState(false);
  // Notes
  const [noteTitle, setNoteTitle] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [noteTags, setNoteTags] = useState("");
  const [noteDeckId, setNoteDeckId] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [previewNoteId, setPreviewNoteId] = useState<string | null>(null);
  // Import
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refreshPending = () => {
    void pendingSyncCount()
      .then(setPendingCount)
      .catch(() => undefined);
    void getStoredConflicts()
      .then(setConflicts)
      .catch(() => undefined);
  };

  const loadDecks = async () => {
    try {
      const local = await db.decks.toArray();
      setDecks(local);
    } catch {
      // Local store unavailable; server list still loads below.
    }
    try {
      const server = await listDecks();
      await db.decks.bulkPut(server.map((d) => ({ ...d, pendingSync: false })));
      setDecks(await db.decks.toArray());
    } catch {
      setError(t("flashcards.errorLoad"));
    }
  };

  const loadCards = async (deckId: string) => {
    try {
      const local = await db.cards.where("deckId").equals(deckId).toArray();
      setCards(local);
    } catch {
      // Ignore; server list still loads below.
    }
    try {
      const server = await listCards(deckId);
      await db.cards.bulkPut(server.map((c) => ({ ...c, pendingSync: false })));
      setCards(await db.cards.where("deckId").equals(deckId).toArray());
    } catch {
      setError(t("flashcards.errorLoad"));
    }
  };

  const loadNotes = async () => {
    try {
      setNotes(await db.notes.toArray());
    } catch {
      // Ignore; server list still loads below.
    }
    try {
      const server = await listNotes();
      await db.notes.bulkPut(server.map((n) => ({ ...n, pendingSync: false })));
      setNotes(await db.notes.toArray());
    } catch {
      setError(t("flashcards.errorLoad"));
    }
  };

  const isLoggedIn = user !== null;

  useEffect(() => {
    if (!isLoggedIn) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void Promise.all([loadDecks(), loadNotes()])
      .catch(() => undefined)
      .finally(() => {
        setLoading(false);
        refreshPending();
      });
  }, [isLoggedIn]);

  useEffect(() => {
    if (selectedDeckId) void loadCards(selectedDeckId);
    else setCards([]);
  }, [selectedDeckId]);

  const retrySync = async () => {
    try {
      await processSyncQueue();
      setError(null);
      await loadDecks();
      await loadNotes();
      if (selectedDeckId) await loadCards(selectedDeckId);
      refreshPending();
    } catch {
      setError(t("flashcards.syncError"));
      refreshPending();
    }
  };

  const addDeck = async (event: React.FormEvent) => {
    event.preventDefault();
    if (deckName.trim().length === 0) return;
    const input: DeckInput = {
      name: deckName.trim(),
      description: deckDescription.trim() === "" ? undefined : deckDescription.trim(),
      tags: splitTagsInput(deckTags),
    };
    const temp: LocalDeck = {
      id: crypto.randomUUID(),
      ...input,
      description: input.description,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      pendingSync: true,
    };
    await db.decks.put(temp);
    setDecks((prev) => [...prev, temp]);
    setDeckName("");
    setDeckDescription("");
    setDeckTags("");
    await enqueueSync({
      entityType: "deck",
      entityId: temp.id,
      operation: "create",
      payload: { ...input, clientId: temp.id },
    }).catch(() => undefined);
    refreshPending();
    try {
      const saved = await createDeck(input);
      await db.decks.delete(temp.id);
      await db.decks.put({ ...saved, pendingSync: false });
      setDecks((prev) => [
        ...prev.filter((d) => d.id !== temp.id),
        { ...saved, pendingSync: false },
      ]);
      refreshPending();
    } catch {
      setError(t("flashcards.syncError"));
    }
  };

  const removeDeck = async (deck: LocalDeck) => {
    await db.decks.delete(deck.id);
    setDecks((prev) => prev.filter((d) => d.id !== deck.id));
    if (selectedDeckId === deck.id) setSelectedDeckId(null);
    await enqueueSync({
      entityType: "deck",
      entityId: deck.id,
      operation: "delete",
      payload: { id: deck.id },
    }).catch(() => undefined);
    refreshPending();
    if (!deck.pendingSync) {
      try {
        await deleteDeck(deck.id);
      } catch {
        setError(t("flashcards.syncError"));
      }
    }
  };

  const addOrSaveCard = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedDeckId || cardFront.trim().length === 0 || cardBack.trim().length === 0) return;
    const input: CardInput = {
      front: cardFront.trim(),
      back: cardBack.trim(),
      imageUrl: cardImageUrl.trim() === "" ? undefined : cardImageUrl.trim(),
      tags: splitTagsInput(cardTags),
    };
    if (editingCardId) {
      const existing = cards.find((c) => c.id === editingCardId);
      if (!existing) return;
      const updated: LocalCard = {
        ...existing,
        ...input,
        updatedAt: new Date().toISOString(),
        pendingSync: true,
      };
      await db.cards.put(updated);
      setCards((prev) => prev.map((c) => (c.id === editingCardId ? updated : c)));
      await enqueueSync({
        entityType: "card",
        entityId: editingCardId,
        operation: "update",
        payload: { ...input },
      }).catch(() => undefined);
      refreshPending();
      setEditingCardId(null);
      setCardFront("");
      setCardBack("");
      setCardImageUrl("");
      setCardTags("");
      try {
        const saved = await updateCard(editingCardId, input);
        await db.cards.put({ ...saved, pendingSync: false });
        setCards((prev) =>
          prev.map((c) => (c.id === editingCardId ? { ...saved, pendingSync: false } : c)),
        );
        refreshPending();
      } catch {
        setError(t("flashcards.syncError"));
      }
      return;
    }
    const now = new Date().toISOString();
    const temp: LocalCard = {
      id: crypto.randomUUID(),
      deckId: selectedDeckId,
      ...input,
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      dueAt: now,
      createdAt: now,
      updatedAt: now,
      pendingSync: true,
    };
    await db.cards.put(temp);
    setCards((prev) => [...prev, temp]);
    setCardFront("");
    setCardBack("");
    setCardImageUrl("");
    setCardTags("");
    await enqueueSync({
      entityType: "card",
      entityId: temp.id,
      operation: "create",
      payload: { ...input, deckId: selectedDeckId, clientId: temp.id },
    }).catch(() => undefined);
    refreshPending();
    try {
      const saved = await createCard(selectedDeckId, input);
      await db.cards.delete(temp.id);
      await db.cards.put({ ...saved, pendingSync: false });
      setCards((prev) => [
        ...prev.filter((c) => c.id !== temp.id),
        { ...saved, pendingSync: false },
      ]);
      refreshPending();
    } catch {
      setError(t("flashcards.syncError"));
    }
  };

  const removeCard = async (card: LocalCard) => {
    await db.cards.delete(card.id);
    setCards((prev) => prev.filter((c) => c.id !== card.id));
    await enqueueSync({
      entityType: "card",
      entityId: card.id,
      operation: "delete",
      payload: { id: card.id },
    }).catch(() => undefined);
    refreshPending();
    if (!card.pendingSync) {
      try {
        await deleteCard(card.id);
      } catch {
        setError(t("flashcards.syncError"));
      }
    }
  };

  const startStudy = async () => {
    setStudyLoading(true);
    setHasStartedStudy(true);
    setStudyDone(false);
    setReviewedCount(0);
    setAgainCount(0);
    setStudyIndex(0);
    setRevealed(false);
    try {
      const due = await listDueCards(selectedDeckId ?? undefined, 50);
      setDueCards(due);
    } catch {
      // Offline: study the locally due cards instead.
      const local = await db.cards.toArray();
      const now = new Date().toISOString();
      setDueCards(
        local
          .filter((c) => (selectedDeckId ? c.deckId === selectedDeckId : true) && c.dueAt <= now)
          .slice(0, 50),
      );
    } finally {
      setStudyLoading(false);
    }
  };

  const gradeCurrentCard = async (quality: number) => {
    const card = dueCards[studyIndex];
    if (!card) return;
    setReviewedCount((count) => count + 1);
    if (quality < 3) setAgainCount((count) => count + 1);
    try {
      const result = await reviewCard(card.id, quality);
      await db.cards.put({ ...result.card, pendingSync: false });
    } catch {
      // Offline: apply SM-2 locally, queue the review, keep studying.
      const local = reviewSm2(
        {
          easeFactor: card.easeFactor,
          intervalDays: card.intervalDays,
          repetitions: card.repetitions,
        },
        quality,
      );
      const updated: LocalCard = {
        ...card,
        easeFactor: local.easeFactor,
        intervalDays: local.intervalDays,
        repetitions: local.repetitions,
        dueAt: local.nextDueAt,
        updatedAt: new Date().toISOString(),
        pendingSync: true,
      };
      await db.cards.put(updated).catch(() => undefined);
      await enqueueSync({
        entityType: "card",
        entityId: card.id,
        operation: "update",
        payload: { review: { quality } },
      }).catch(() => undefined);
      refreshPending();
    }
    setRevealed(false);
    if (studyIndex + 1 >= dueCards.length) {
      setStudyDone(true);
    } else {
      setStudyIndex((index) => index + 1);
    }
  };

  const saveNote = async (event: React.FormEvent) => {
    event.preventDefault();
    if (noteTitle.trim().length === 0) return;
    const input: NoteInput = {
      title: noteTitle.trim(),
      bodyMarkdown: noteBody,
      tags: splitTagsInput(noteTags),
      deckId: noteDeckId === "" ? undefined : noteDeckId,
    };
    if (editingNoteId) {
      const existing = notes.find((n) => n.id === editingNoteId);
      if (!existing) return;
      const updated: LocalNote = {
        ...existing,
        ...input,
        updatedAt: new Date().toISOString(),
        pendingSync: true,
      };
      await db.notes.put(updated);
      setNotes((prev) => prev.map((n) => (n.id === editingNoteId ? updated : n)));
      await enqueueSync({
        entityType: "note",
        entityId: editingNoteId,
        operation: "update",
        payload: { ...input },
      }).catch(() => undefined);
      refreshPending();
      setEditingNoteId(null);
      setNoteTitle("");
      setNoteBody("");
      setNoteTags("");
      setNoteDeckId("");
      try {
        const saved = await updateNote(editingNoteId, input);
        await db.notes.put({ ...saved, pendingSync: false });
        setNotes((prev) =>
          prev.map((n) => (n.id === editingNoteId ? { ...saved, pendingSync: false } : n)),
        );
        refreshPending();
      } catch {
        setError(t("flashcards.syncError"));
      }
      return;
    }
    const now = new Date().toISOString();
    const temp: LocalNote = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: now,
      updatedAt: now,
      pendingSync: true,
    };
    await db.notes.put(temp);
    setNotes((prev) => [...prev, temp]);
    setNoteTitle("");
    setNoteBody("");
    setNoteTags("");
    setNoteDeckId("");
    await enqueueSync({
      entityType: "note",
      entityId: temp.id,
      operation: "create",
      payload: { ...input, clientId: temp.id },
    }).catch(() => undefined);
    refreshPending();
    try {
      const saved = await createNote(input);
      await db.notes.delete(temp.id);
      await db.notes.put({ ...saved, pendingSync: false });
      setNotes((prev) => [
        ...prev.filter((n) => n.id !== temp.id),
        { ...saved, pendingSync: false },
      ]);
      refreshPending();
    } catch {
      setError(t("flashcards.syncError"));
    }
  };

  const removeNote = async (note: LocalNote) => {
    await db.notes.delete(note.id);
    setNotes((prev) => prev.filter((n) => n.id !== note.id));
    await enqueueSync({
      entityType: "note",
      entityId: note.id,
      operation: "delete",
      payload: { id: note.id },
    }).catch(() => undefined);
    refreshPending();
    if (!note.pendingSync) {
      try {
        await deleteNote(note.id);
      } catch {
        setError(t("flashcards.syncError"));
      }
    }
  };

  const handleImportFile = async (file: File) => {
    setImporting(true);
    setImportResult(null);
    try {
      const payload = await file.text();
      const format = file.name.toLowerCase().endsWith(".json") ? "json" : "csv";
      const result = await importCards({ format, deckId: selectedDeckId ?? undefined, payload });
      setImportResult(result);
      await loadDecks();
      if (selectedDeckId) await loadCards(selectedDeckId);
    } catch {
      setImportResult({ imported: 0, skipped: 0, errors: [t("flashcards.importFailed")] });
    } finally {
      setImporting(false);
    }
  };

  const filteredNotes = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (query.length === 0) return notes;
    return notes.filter(
      (note) =>
        note.title.toLowerCase().includes(query) ||
        note.bodyMarkdown.toLowerCase().includes(query) ||
        note.tags.some((tag) => tag.toLowerCase().includes(query)),
    );
  }, [notes, search]);

  const selectedDeck = decks.find((d) => d.id === selectedDeckId) ?? null;
  const currentCard = dueCards[studyIndex] ?? null;

  if (authLoading) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-10" role="status">
        <p className="text-slate-600 dark:text-slate-300">{t("common.loading")}</p>
      </div>
    );
  }
  if (!user) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10 text-center">
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
          {t("flashcards.title")}
        </h1>
        <p className="mt-2 text-slate-600 dark:text-slate-300">{t("auth.loginRequired")}</p>
        <Link
          to="/login"
          className="mt-4 inline-block min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
        >
          {t("nav.login")}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
        {t("flashcards.title")}
      </h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t("flashcards.subtitle")}</p>

      {pendingCount > 0 ? (
        <div
          className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 p-3"
          role="status"
        >
          <span className="text-sm font-semibold text-amber-900 dark:text-amber-200">
            {t("flashcards.pendingSyncCount").replace("{count}", String(pendingCount))}
          </span>
          <button type="button" className={secondaryButtonClass} onClick={() => void retrySync()}>
            {t("common.retry")}
          </button>
        </div>
      ) : null}
      {conflicts.length > 0 ? (
        <p
          className="mt-3 rounded-xl border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 p-3 text-sm text-amber-900 dark:text-amber-200"
          role="status"
        >
          {t("flashcards.conflictNotice")}: {conflicts.join(", ")}
        </p>
      ) : null}
      {error ? (
        <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-6 flex gap-2" role="tablist" aria-label={t("flashcards.title")}>
        {(
          [
            ["decks", "flashcards.tabDecks"],
            ["study", "flashcards.tabStudy"],
            ["notes", "flashcards.tabNotes"],
          ] as const
        ).map(([value, labelKey]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={tab === value ? buttonClass : secondaryButtonClass}
            onClick={() => setTab(value)}
          >
            {t(labelKey)}
          </button>
        ))}
      </div>

      {tab === "decks" ? (
        <section className="mt-6" aria-label={t("flashcards.tabDecks")}>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {t("flashcards.decksTitle")}
          </h2>
          <form
            onSubmit={(e) => void addDeck(e)}
            className="mt-4 grid gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 sm:grid-cols-3"
          >
            <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t("flashcards.deckName")}
              <input
                className={inputClass}
                value={deckName}
                onChange={(e) => setDeckName(e.target.value)}
                required
                aria-label={t("flashcards.deckName")}
              />
            </label>
            <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t("flashcards.deckDescription")}
              <input
                className={inputClass}
                value={deckDescription}
                onChange={(e) => setDeckDescription(e.target.value)}
                aria-label={t("flashcards.deckDescription")}
              />
            </label>
            <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t("flashcards.tags")}
              <input
                className={inputClass}
                value={deckTags}
                onChange={(e) => setDeckTags(e.target.value)}
                placeholder={t("flashcards.searchPlaceholder")}
                aria-label={t("flashcards.tags")}
              />
            </label>
            <div className="sm:col-span-3">
              <button type="submit" className={buttonClass}>
                {t("flashcards.createDeck")}
              </button>
            </div>
          </form>

          {loading ? (
            <div className="mt-4">
              <SkeletonList rows={2} rowClassName="h-16" label={t("common.loading")} />
            </div>
          ) : decks.length === 0 ? (
            <p className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 text-sm text-slate-600 dark:text-slate-300">
              {t("flashcards.emptyDecks")}
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {decks.map((deck) => (
                <li
                  key={deck.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{deck.name}</p>
                      {deck.description ? (
                        <p className="text-sm text-slate-600 dark:text-slate-300">
                          {deck.description}
                        </p>
                      ) : null}
                      {deck.tags.length > 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {deck.tags.join(", ")}
                        </p>
                      ) : null}
                      {deck.pendingSync ? (
                        <span className="mt-2 inline-block rounded-full bg-amber-100 dark:bg-amber-900/40 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-200">
                          {t("flashcards.pendingSync")}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={selectedDeckId === deck.id ? buttonClass : secondaryButtonClass}
                        onClick={() =>
                          setSelectedDeckId(selectedDeckId === deck.id ? null : deck.id)
                        }
                        aria-expanded={selectedDeckId === deck.id}
                      >
                        {selectedDeckId === deck.id
                          ? t("flashcards.hideCards")
                          : t("flashcards.showCards")}
                      </button>
                      <button
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => void removeDeck(deck)}
                        aria-label={`${t("common.delete")} ${deck.name}`}
                      >
                        {t("common.delete")}
                      </button>
                    </div>
                  </div>

                  {selectedDeckId === deck.id ? (
                    <div className="mt-4 border-t border-slate-200 dark:border-slate-700 pt-4">
                      <h3 className="font-bold text-slate-900 dark:text-white">
                        {t("flashcards.cardsTitle")}
                      </h3>
                      <form
                        onSubmit={(e) => void addOrSaveCard(e)}
                        className="mt-3 grid gap-3 sm:grid-cols-2"
                      >
                        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                          {t("flashcards.cardFront")}
                          <textarea
                            className={`${inputClass} min-h-[64px]`}
                            value={cardFront}
                            onChange={(e) => setCardFront(e.target.value)}
                            required
                            aria-label={t("flashcards.cardFront")}
                          />
                        </label>
                        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                          {t("flashcards.cardBack")}
                          <textarea
                            className={`${inputClass} min-h-[64px]`}
                            value={cardBack}
                            onChange={(e) => setCardBack(e.target.value)}
                            required
                            aria-label={t("flashcards.cardBack")}
                          />
                        </label>
                        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                          {t("flashcards.cardImageUrl")}
                          <input
                            className={inputClass}
                            type="url"
                            value={cardImageUrl}
                            onChange={(e) => setCardImageUrl(e.target.value)}
                            aria-label={t("flashcards.cardImageUrl")}
                          />
                        </label>
                        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                          {t("flashcards.tags")}
                          <input
                            className={inputClass}
                            value={cardTags}
                            onChange={(e) => setCardTags(e.target.value)}
                            aria-label={t("flashcards.tags")}
                          />
                        </label>
                        <div className="sm:col-span-2 flex gap-2">
                          <button type="submit" className={buttonClass}>
                            {editingCardId ? t("common.save") : t("flashcards.addCard")}
                          </button>
                          {editingCardId ? (
                            <button
                              type="button"
                              className={secondaryButtonClass}
                              onClick={() => {
                                setEditingCardId(null);
                                setCardFront("");
                                setCardBack("");
                                setCardImageUrl("");
                                setCardTags("");
                              }}
                            >
                              {t("common.cancel")}
                            </button>
                          ) : null}
                        </div>
                      </form>
                      {cards.length === 0 ? (
                        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
                          {t("flashcards.emptyCards")}
                        </p>
                      ) : (
                        <ul className="mt-3 space-y-2">
                          {cards.map((card) => (
                            <li
                              key={card.id}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 p-3"
                            >
                              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                {card.front}
                              </p>
                              <p className="text-sm text-slate-600 dark:text-slate-300">
                                {card.back}
                              </p>
                              {card.imageUrl ? (
                                <img
                                  src={card.imageUrl}
                                  alt=""
                                  className="mt-2 max-h-40 rounded-lg"
                                  loading="lazy"
                                />
                              ) : null}
                              <div className="mt-2 flex gap-2">
                                <button
                                  type="button"
                                  className={secondaryButtonClass}
                                  onClick={() => {
                                    setEditingCardId(card.id);
                                    setCardFront(card.front);
                                    setCardBack(card.back);
                                    setCardImageUrl(card.imageUrl ?? "");
                                    setCardTags(card.tags.join(", "));
                                  }}
                                >
                                  {t("common.edit")}
                                </button>
                                <button
                                  type="button"
                                  className={secondaryButtonClass}
                                  onClick={() => void removeCard(card)}
                                >
                                  {t("common.delete")}
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          <section
            className="mt-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
            aria-labelledby="import-export-heading"
          >
            <h2
              id="import-export-heading"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              {t("flashcards.importExportTitle")}
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.json"
                className="hidden"
                aria-label={t("flashcards.importFile")}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportFile(file);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className={buttonClass}
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
              >
                {importing ? t("common.loading") : t("flashcards.importFile")}
              </button>
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() =>
                  void exportCards("csv", selectedDeckId ?? undefined).catch(() =>
                    setError(t("flashcards.errorLoad")),
                  )
                }
              >
                {t("flashcards.exportCsv")}
              </button>
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() =>
                  void exportCards("json", selectedDeckId ?? undefined).catch(() =>
                    setError(t("flashcards.errorLoad")),
                  )
                }
              >
                {t("flashcards.exportJson")}
              </button>
            </div>
            {importResult ? (
              <div
                className="mt-4 rounded-lg bg-slate-50 dark:bg-slate-800 p-3 text-sm"
                role="status"
              >
                <p>
                  {t("flashcards.importImported").replace("{count}", String(importResult.imported))}{" "}
                  · {t("flashcards.importSkipped").replace("{count}", String(importResult.skipped))}{" "}
                  ·{" "}
                  {t("flashcards.importErrors").replace(
                    "{count}",
                    String(importResult.errors.length),
                  )}
                </p>
                {importResult.errors.length > 0 ? (
                  <ul className="mt-2 list-disc pl-5 text-red-700 dark:text-red-300">
                    {importResult.errors.map((message, index) => (
                      <li key={index}>{message}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </section>
        </section>
      ) : null}

      {tab === "study" ? (
        <section className="mt-6" aria-label={t("flashcards.tabStudy")}>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {t("flashcards.studyTitle")}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {selectedDeck
              ? t("flashcards.studyingDeck").replace("{name}", selectedDeck.name)
              : t("flashcards.studyAllDecks")}
          </p>
          {!hasStartedStudy ? (
            <button
              type="button"
              className={`${buttonClass} mt-4`}
              disabled={studyLoading}
              onClick={() => void startStudy()}
            >
              {studyLoading ? t("common.loading") : t("flashcards.startStudy")}
            </button>
          ) : null}
          {studyDone ? (
            <div
              className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
              role="status"
            >
              <h3 className="font-bold text-slate-900 dark:text-white">
                {t("flashcards.sessionSummary")}
              </h3>
              <p className="mt-2 text-sm text-slate-800 dark:text-slate-100">
                {t("flashcards.reviewedCount").replace("{count}", String(reviewedCount))} ·{" "}
                {t("flashcards.againCount").replace("{count}", String(againCount))} ·{" "}
                {t("flashcards.dueCount").replace(
                  "{count}",
                  String(Math.max(0, dueCards.length - reviewedCount)),
                )}
              </p>
              <button
                type="button"
                className={`${buttonClass} mt-3`}
                onClick={() => {
                  setDueCards([]);
                  setStudyDone(false);
                  setHasStartedStudy(false);
                  setStudyIndex(0);
                }}
              >
                {t("flashcards.studyAgain")}
              </button>
            </div>
          ) : currentCard ? (
            <div className="mt-4">
              <p className="text-sm text-slate-600 dark:text-slate-300" role="status">
                {t("flashcards.cardProgress")
                  .replace("{current}", String(studyIndex + 1))
                  .replace("{total}", String(dueCards.length))}
              </p>
              <div
                className={`flashcard-flip mt-3 ${revealed ? "flipped" : ""}`}
                role="button"
                tabIndex={0}
                aria-label={revealed ? t("flashcards.cardBack") : t("flashcards.cardFront")}
                onClick={() => setRevealed((value) => !value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setRevealed((value) => !value);
                  }
                }}
              >
                <div className="flashcard-flip-inner min-h-[220px]">
                  <div className="flashcard-flip-face flex min-h-[220px] items-center justify-center rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 p-6 text-center">
                    <p className="text-lg font-bold text-slate-900 dark:text-white">
                      {currentCard.front}
                    </p>
                  </div>
                  <div className="flashcard-flip-face flashcard-flip-back flex min-h-[220px] items-center justify-center rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 p-6 text-center">
                    <div>
                      <p className="text-lg text-slate-900 dark:text-white">{currentCard.back}</p>
                      {currentCard.imageUrl ? (
                        <img
                          src={currentCard.imageUrl}
                          alt=""
                          className="mx-auto mt-3 max-h-40 rounded-lg"
                          loading="lazy"
                        />
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
              {!revealed ? (
                <button
                  type="button"
                  className={`${buttonClass} mt-4`}
                  onClick={() => setRevealed(true)}
                >
                  {t("flashcards.revealAnswer")}
                </button>
              ) : (
                <div className="mt-4" role="group" aria-label={t("flashcards.gradeLabel")}>
                  <p className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {t("flashcards.gradeLabel")}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {STUDY_GRADES.map((grade) => (
                      <button
                        key={grade.key}
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => void gradeCurrentCard(grade.quality)}
                      >
                        {t(
                          `flashcards.grade${grade.key.charAt(0).toUpperCase()}${grade.key.slice(1)}`,
                        )}{" "}
                        ({grade.quality})
                      </button>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                    {t("flashcards.qualityScale")}: 0 = {t("flashcards.quality0")}, 1 ={" "}
                    {t("flashcards.quality1")}, 2 = {t("flashcards.quality2")}, 3 ={" "}
                    {t("flashcards.quality3")}, 4 = {t("flashcards.quality4")}, 5 ={" "}
                    {t("flashcards.quality5")}
                  </p>
                </div>
              )}
            </div>
          ) : hasStartedStudy && dueCards.length === 0 && !studyLoading ? (
            <p className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 text-sm text-slate-600 dark:text-slate-300">
              {t("flashcards.noDueCards")}
            </p>
          ) : null}
        </section>
      ) : null}

      {tab === "notes" ? (
        <section className="mt-6" aria-label={t("flashcards.tabNotes")}>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {t("flashcards.notesTitle")}
          </h2>
          <label className="mt-4 block text-sm font-semibold text-slate-800 dark:text-slate-100">
            {t("common.search")}
            <input
              className={inputClass}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("flashcards.searchNotesPlaceholder")}
              aria-label={t("flashcards.searchNotesPlaceholder")}
            />
          </label>
          <form
            onSubmit={(e) => void saveNote(e)}
            className="mt-4 grid gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 sm:grid-cols-2"
          >
            <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t("flashcards.noteTitle")}
              <input
                className={inputClass}
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                required
                aria-label={t("flashcards.noteTitle")}
              />
            </label>
            <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t("flashcards.noteDeck")}
              <select
                className={inputClass}
                value={noteDeckId}
                onChange={(e) => setNoteDeckId(e.target.value)}
                aria-label={t("flashcards.noteDeck")}
              >
                <option value="">{t("flashcards.noDeck")}</option>
                {decks.map((deck) => (
                  <option key={deck.id} value={deck.id}>
                    {deck.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100 sm:col-span-2">
              {t("flashcards.noteBody")}
              <textarea
                className={`${inputClass} min-h-[160px]`}
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                aria-label={t("flashcards.noteBody")}
              />
            </label>
            <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t("flashcards.tags")}
              <input
                className={inputClass}
                value={noteTags}
                onChange={(e) => setNoteTags(e.target.value)}
                aria-label={t("flashcards.tags")}
              />
            </label>
            <div className="flex items-end gap-2">
              <button type="submit" className={buttonClass}>
                {editingNoteId ? t("common.save") : t("flashcards.addNote")}
              </button>
              {editingNoteId ? (
                <button
                  type="button"
                  className={secondaryButtonClass}
                  onClick={() => {
                    setEditingNoteId(null);
                    setNoteTitle("");
                    setNoteBody("");
                    setNoteTags("");
                    setNoteDeckId("");
                  }}
                >
                  {t("common.cancel")}
                </button>
              ) : null}
            </div>
          </form>

          {filteredNotes.length === 0 ? (
            <p className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 text-sm text-slate-600 dark:text-slate-300">
              {search.trim().length > 0 ? t("flashcards.noNotesMatch") : t("flashcards.emptyNotes")}
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {filteredNotes.map((note) => (
                <li
                  key={note.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{note.title}</p>
                      {note.tags.length > 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {note.tags.join(", ")}
                        </p>
                      ) : null}
                      {note.pendingSync ? (
                        <span className="mt-2 inline-block rounded-full bg-amber-100 dark:bg-amber-900/40 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-200">
                          {t("flashcards.pendingSync")}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => setPreviewNoteId(previewNoteId === note.id ? null : note.id)}
                        aria-expanded={previewNoteId === note.id}
                      >
                        {previewNoteId === note.id
                          ? t("flashcards.hidePreview")
                          : t("flashcards.showPreview")}
                      </button>
                      <button
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => {
                          setEditingNoteId(note.id);
                          setNoteTitle(note.title);
                          setNoteBody(note.bodyMarkdown);
                          setNoteTags(note.tags.join(", "));
                          setNoteDeckId(note.deckId ?? "");
                        }}
                      >
                        {t("common.edit")}
                      </button>
                      <button
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => void removeNote(note)}
                      >
                        {t("common.delete")}
                      </button>
                    </div>
                  </div>
                  {previewNoteId === note.id ? (
                    <div
                      className="prose mt-3 max-w-none text-sm text-slate-800 dark:text-slate-100 [&_h1]:text-lg [&_h1]:font-bold [&_h2]:text-base [&_h2]:font-bold [&_h3]:font-bold [&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1"
                      dangerouslySetInnerHTML={{ __html: renderMarkdown(note.bodyMarkdown) }}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
