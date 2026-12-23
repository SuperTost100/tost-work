import { useCallback, useRef, useState } from "react";
import type { SectionKey } from "../../../shared/model";

/** What the guide's page has open. `at` is the heading it opens at, and `visit` counts the times something was opened. */
export interface GuideSpot {
  /** Null on the guide's first page. */
  article: string | null;
  at?: string;
  visit: number;
}

/**
 * Where the user is in the guide. It lives above the page, so an article, how far it's scrolled and a search are still
 * there after a trip to another section, until the app closes.
 */
export function useGuide() {
  const [spot, setSpot] = useState<GuideSpot>({ article: null, visit: 0 });
  const [query, setQuery] = useState("");
  /** How far the article is scrolled. Null while a new one opens, which starts from its top or its heading. */
  const scroll = useRef<number | null>(null);
  /** The sections turned on from an article, whose card then says so. */
  const [turnedOn, setTurnedOn] = useState<SectionKey[]>([]);
  const open = useCallback((article: string | null, at?: string) => {
    scroll.current = null;
    setSpot((s) => ({ article, at, visit: s.visit + 1 }));
  }, []);
  return { spot, open, query, setQuery, scroll, turnedOn, setTurnedOn };
}

export type Guide = ReturnType<typeof useGuide>;
