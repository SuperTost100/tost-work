import { createContext, useContext } from "react";

/** The two ways to the app's guide (#127, #222), as `App` gives them to any screen. */
export interface GuideActions {
  /** Opens an article, or What's new for `NEWS`, at one of its headings when it's given. */
  openGuide: (id: string, heading?: string) => void;
  /** Opens New task with a question about the app in the box and no project. The user sends it. */
  askAboutApp: (question: string) => void;
}

export const GuideContext = createContext<GuideActions>({ openGuide: () => {}, askAboutApp: () => {} });
export const useGuide = (): GuideActions => useContext(GuideContext);
