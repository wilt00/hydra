import * as SecureStore from "expo-secure-store";
import React, {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Platform } from "react-native";
import {
  useMMKVBoolean,
  useMMKVObject,
  useMMKVString,
} from "react-native-mmkv";

import {
  checkPangramSession,
  getPangramWordCount,
  limitPangramText,
  PangramAPIError,
  PangramResult,
  PangramScannablePost,
  PangramUser,
  PANGRAM_MIN_WORDS,
  scanRedditPostWithPangram,
} from "../api/Pangram";
import KeyStore from "../utils/KeyStore";

const PANGRAM_SESSION_KEY = "pangramSessionId";
const PANGRAM_ENABLED_KEY = "pangramEnabled";
const PANGRAM_EMAIL_KEY = "pangramEmail";
const PANGRAM_RESULT_CACHE_KEY = "pangramResultCache";
const PANGRAM_CACHE_LIFETIME = 24 * 60 * 60 * 1_000;
const PANGRAM_MAX_CACHED_RESULTS = 100;

type PangramScan =
  | { status: "loading" }
  | { status: "too-short" }
  | { status: "error"; message: string }
  | { status: "complete"; result: PangramResult };

type StoredScan = PangramScan & { textKey: string };
type PangramResultCache = Record<
  string,
  { result: PangramResult; cachedAt: number }
>;

type PangramContextType = {
  ready: boolean;
  connected: boolean;
  enabled: boolean;
  email: string | null;
  connect: (user: PangramUser) => Promise<void>;
  disconnect: () => Promise<void>;
  setEnabled: (enabled: boolean) => void;
  scanPost: (post: PangramScannablePost) => void;
  getPostScan: (post: PangramScannablePost) => PangramScan | undefined;
};

const initialContext: PangramContextType = {
  ready: false,
  connected: false,
  enabled: false,
  email: null,
  connect: async () => {},
  disconnect: async () => {},
  setEnabled: () => {},
  scanPost: () => {},
  getPostScan: () => undefined,
};

export const PangramContext = createContext(initialContext);

function hashPangramText(text: string): string {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

async function getStoredSessionId(): Promise<string | null> {
  if (Platform.OS === "web") {
    return KeyStore.getString(PANGRAM_SESSION_KEY) ?? null;
  }
  return SecureStore.getItemAsync(PANGRAM_SESSION_KEY);
}

async function storeSessionId(sessionId: string): Promise<void> {
  if (Platform.OS === "web") {
    KeyStore.set(PANGRAM_SESSION_KEY, sessionId);
    return;
  }
  await SecureStore.setItemAsync(PANGRAM_SESSION_KEY, sessionId);
}

async function deleteStoredSessionId(): Promise<void> {
  if (Platform.OS === "web") {
    KeyStore.remove(PANGRAM_SESSION_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(PANGRAM_SESSION_KEY);
}

export function PangramProvider({ children }: React.PropsWithChildren) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [scans, setScans] = useState<Record<string, StoredScan>>({});
  const [storedEnabled, storeEnabled] = useMMKVBoolean(PANGRAM_ENABLED_KEY);
  const [storedEmail, storeEmail] = useMMKVString(PANGRAM_EMAIL_KEY);
  const [storedResultCache, storeResultCache] =
    useMMKVObject<PangramResultCache>(PANGRAM_RESULT_CACHE_KEY);

  const enabled = !!sessionId && (storedEnabled ?? true);
  const persistentCache = useRef<PangramResultCache>(storedResultCache ?? {});
  const resultCache = useRef(new Map(Object.entries(persistentCache.current)));
  const pendingScans = useRef(new Map<string, Promise<PangramResult>>());
  const queue = useRef<(() => void)[]>([]);
  const queueRunning = useRef(false);
  const sessionGeneration = useRef(0);

  const clearSession = useCallback(async () => {
    sessionGeneration.current++;
    setSessionId(null);
    storeEmail(undefined);
    setScans({});
    resultCache.current.clear();
    persistentCache.current = {};
    storeResultCache({});
    pendingScans.current.clear();
    queue.current = [];
    await deleteStoredSessionId();
  }, [storeEmail, storeResultCache]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const storedSessionId = await getStoredSessionId();
      if (cancelled) return;
      if (!storedSessionId) {
        setReady(true);
        return;
      }

      setSessionId(storedSessionId);
      setReady(true);
      try {
        const user = await checkPangramSession(storedSessionId);
        if (!cancelled && user.email) storeEmail(user.email);
      } catch (error) {
        if (
          !cancelled &&
          error instanceof PangramAPIError &&
          error.status === 401
        ) {
          await clearSession();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clearSession, storeEmail]);

  const connect = useCallback(
    (loginUser: PangramUser) => {
      // The Pangram login page has already authenticated this session. Match
      // the browser extension by accepting the user payload it posts instead
      // of immediately re-checking it; the check-session endpoint can briefly
      // return "Not authenticated" while a new login is being established.
      sessionGeneration.current++;
      setSessionId(loginUser.sessionId);
      storeEmail(loginUser.email);
      storeEnabled(true);

      // Do not hold the WebView open while secure storage completes. Pangram
      // immediately navigates its extension login flow to browser onboarding.
      // The in-memory session is already usable, and persistence failures must
      // not turn a successful Pangram login into an authentication error.
      storeSessionId(loginUser.sessionId).catch((error) =>
        console.error("Unable to persist Pangram session", error),
      );
      return Promise.resolve();
    },
    [storeEmail, storeEnabled],
  );

  const runNextQueuedScan = useCallback(() => {
    if (queueRunning.current) return;
    const next = queue.current.shift();
    if (!next) return;
    queueRunning.current = true;
    next();
  }, []);

  const enqueueScan = useCallback(
    (task: () => Promise<PangramResult>) =>
      new Promise<PangramResult>((resolve, reject) => {
        queue.current.push(() => {
          task()
            .then(resolve, reject)
            .finally(() => {
              queueRunning.current = false;
              runNextQueuedScan();
            });
        });
        runNextQueuedScan();
      }),
    [runNextQueuedScan],
  );

  const scanPost = useCallback(
    (post: PangramScannablePost) => {
      if (!enabled || !sessionId) return;
      const textKey = limitPangramText(post.text);
      if (scans[post.id]?.textKey === textKey) return;

      if (getPangramWordCount(post.text) < PANGRAM_MIN_WORDS) {
        setScans((current) => ({
          ...current,
          [post.id]: { status: "too-short", textKey },
        }));
        return;
      }

      const cacheKey = hashPangramText(textKey);
      const cached = resultCache.current.get(cacheKey);
      if (cached && Date.now() - cached.cachedAt < PANGRAM_CACHE_LIFETIME) {
        setScans((current) => ({
          ...current,
          [post.id]: { status: "complete", result: cached.result, textKey },
        }));
        return;
      }

      setScans((current) => ({
        ...current,
        [post.id]: { status: "loading", textKey },
      }));

      const generation = sessionGeneration.current;
      let request = pendingScans.current.get(textKey);
      if (!request) {
        request = enqueueScan(() => scanRedditPostWithPangram(sessionId, post));
        pendingScans.current.set(textKey, request);
      }
      request
        .then((result) => {
          if (generation !== sessionGeneration.current) return;
          const now = Date.now();
          resultCache.current.set(cacheKey, { result, cachedAt: now });
          const updatedCache: PangramResultCache = {
            ...persistentCache.current,
            [cacheKey]: { result, cachedAt: now },
          };
          const cacheKeys = Object.keys(updatedCache)
            .filter(
              (key) =>
                now - updatedCache[key].cachedAt < PANGRAM_CACHE_LIFETIME,
            )
            .sort((a, b) => updatedCache[b].cachedAt - updatedCache[a].cachedAt)
            .slice(0, PANGRAM_MAX_CACHED_RESULTS);
          persistentCache.current = Object.fromEntries(
            cacheKeys.map((key) => [key, updatedCache[key]]),
          );
          storeResultCache(persistentCache.current);
          setScans((current) => ({
            ...current,
            [post.id]: { status: "complete", result, textKey },
          }));
        })
        .catch((error) => {
          if (generation !== sessionGeneration.current) return;
          const message =
            error instanceof PangramAPIError
              ? error.message
              : "Pangram scan failed";
          setScans((current) => ({
            ...current,
            [post.id]: { status: "error", message, textKey },
          }));
          if (error instanceof PangramAPIError && error.status === 401) {
            clearSession();
          }
        })
        .finally(() => {
          if (pendingScans.current.get(textKey) === request) {
            pendingScans.current.delete(textKey);
          }
        });
    },
    [clearSession, enabled, enqueueScan, scans, sessionId, storeResultCache],
  );

  const getPostScan = useCallback(
    (post: PangramScannablePost): PangramScan | undefined => {
      const scan = scans[post.id];
      if (!scan) return undefined;
      const textKey = limitPangramText(post.text);
      return scan.textKey === textKey ? scan : undefined;
    },
    [scans],
  );

  const value = useMemo<PangramContextType>(
    () => ({
      ready,
      connected: !!sessionId,
      enabled,
      email: storedEmail ?? null,
      connect,
      disconnect: clearSession,
      setEnabled: storeEnabled,
      scanPost,
      getPostScan,
    }),
    [
      clearSession,
      connect,
      enabled,
      getPostScan,
      ready,
      scanPost,
      sessionId,
      storeEnabled,
      storedEmail,
    ],
  );

  return (
    <PangramContext.Provider value={value}>{children}</PangramContext.Provider>
  );
}
