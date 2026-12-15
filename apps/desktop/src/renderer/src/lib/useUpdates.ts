import { useEffect, useState } from "react";
import type { TostWorkApi, UpdateState } from "../../../shared/api";

/** Where the app's updater stands, kept current as it changes. Null until the main process has answered. */
export function useUpdates(api: TostWorkApi | undefined): UpdateState | null {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    if (!api) return;
    let alive = true;
    const off = api.updates.onChange(setState);
    // A change that came while the first answer was on its way is newer, so it stays.
    void api.updates.state().then(
      (first) => alive && setState((now) => now ?? first),
      () => {},
    );
    return () => {
      alive = false;
      off();
    };
  }, [api]);
  return state;
}
