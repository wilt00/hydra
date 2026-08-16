import { Post } from "./Posts";

const PANGRAM_API_URL = "https://web.pangram.com";

export const PANGRAM_MIN_WORDS = 50;
export const PANGRAM_MAX_WORDS = 500;

export type PangramCategory = "ai" | "ai-assisted" | "mixed" | "human";

export type PangramUser = {
  email?: string;
  sessionId: string;
  plan?: { active?: boolean };
  institutionalLicense?: { active?: boolean };
  individualLicense?: { active?: boolean };
  organizationLicense?: { active?: boolean };
};

export type PangramResult = {
  prediction?: string;
  prediction_short?: string;
  badge_category?: PangramCategory;
  text_query?: string;
  fraction_ai?: number;
  fraction_ai_assisted?: number;
  fraction_mixed?: number;
  fraction_human?: number;
  percent_ai?: number;
  percent_mixed?: number;
  percent_human?: number;
  version?: string;
};

export class PangramAPIError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "PangramAPIError";
    this.status = status;
  }
}

async function pangramRequest<T>(path: string, body: object): Promise<T> {
  const abortController = new AbortController();
  const timeout = setTimeout(() => abortController.abort(), 30_000);
  let response: Response;
  try {
    response = await fetch(`${PANGRAM_API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: abortController.signal,
    });
  } finally {
    clearTimeout(timeout);
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    throw new PangramAPIError(
      `Pangram returned an unexpected response (${response.status})`,
      response.status,
    );
  }

  const result = await response.json();
  if (
    !response.ok ||
    (result && typeof result === "object" && "error" in result)
  ) {
    const message =
      result && typeof result === "object" && "error" in result
        ? String(result.error)
        : `Pangram request failed (${response.status})`;
    throw new PangramAPIError(message, response.status);
  }
  return result as T;
}

export async function checkPangramSession(
  sessionId: string,
): Promise<PangramUser> {
  const response = await pangramRequest<{ user: PangramUser }>(
    "/api/chrome/check-session/",
    { sessionId },
  );
  if (!response.user?.sessionId) {
    throw new PangramAPIError("Pangram session is invalid", 401);
  }
  return response.user;
}

export function getPangramWordCount(text: string): number {
  return [
    ...new Intl.Segmenter(undefined, { granularity: "word" }).segment(text),
  ].filter((segment) => segment.isWordLike).length;
}

export function limitPangramText(text: string): string {
  const segments = [
    ...new Intl.Segmenter(undefined, { granularity: "word" }).segment(text),
  ];
  const lastWord = segments.filter((segment) => segment.isWordLike)[
    PANGRAM_MAX_WORDS - 1
  ];
  return (
    lastWord ? text.slice(0, lastWord.index + lastWord.segment.length) : text
  ).trim();
}

export function getPangramCategory(result: PangramResult): PangramCategory {
  if (result.badge_category) return result.badge_category;
  const prediction = (
    result.prediction_short ??
    result.prediction ??
    ""
  ).toLowerCase();
  if (prediction.includes("human") || prediction === "unlikely ai") {
    return "human";
  }
  if (prediction === "ai-assisted" || prediction === "ai assisted") {
    return "ai-assisted";
  }
  return prediction.includes("mixed") ? "mixed" : "ai";
}

export type PangramScannablePost = Pick<
  Post,
  | "id"
  | "text"
  | "link"
  | "title"
  | "createdAt"
  | "author"
  | "commentCount"
  | "upvotes"
>;

export async function scanRedditPostWithPangram(
  sessionId: string,
  post: PangramScannablePost,
): Promise<PangramResult> {
  const text = limitPangramText(post.text);
  return pangramRequest<PangramResult>("/api/feed/predict", {
    text,
    sessionId,
    domain: "reddit",
    content_type: "post",
    url: post.link,
    title: post.title,
    source_date: new Date(post.createdAt * 1_000).toISOString(),
    author_platform_id: post.author.toLowerCase(),
    author_name: post.author,
    engagement: {
      comment_count: post.commentCount,
      like_count: post.upvotes,
    },
  });
}
