import { Menu } from "@base-ui/react/menu";
import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Icon } from "@/lib/Icon";
import { lastModelChoices, rememberModelChoices } from "@/lib/lastModelChoices";
import { LanguageContext, useT } from "@/lib/useT";
import type { TostWorkApi } from "../../../shared/api";
import type { MessageKey } from "../../../shared/i18n";
import type { Level, Task } from "../../../shared/model";
import {
  choiceFromModel,
  EFFORTS,
  effortsFor,
  limitChoices,
  type ModelChoices,
  type ModelPick,
  modelName,
  nameFromId,
  nearestEffort,
  newestOfEachFamily,
  PRESETS,
  type Preset,
  pickOn,
  resolvePreset,
} from "../../../shared/modelChoice";

const PRESET_ICON: Record<Preset, string> = { fast: "flash", balanced: "balance", thorough: "brain" };

/** The word for a reasoning level. A level the app has no word for (cli-funnel may add one) shows as it is. */
function useEffortWord() {
  const t = useT();
  return (effort: string) =>
    (EFFORTS as readonly string[]).includes(effort) ? t(`model.effort.${effort}` as MessageKey) : effort;
}

/**
 * What a started task runs on, for its side panel row: the choice the user made as the row's title, then the model and
 * reasoning level behind it, at every level, so people learn which AI does the work. "Personalizzato" for a model
 * picked from the full list; a task from before choices were kept is titled "Modello".
 */
export function ModelUsed({ task }: { task: Pick<Task, "choice" | "model" | "effort"> }) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const effortWord = useEffortWord();
  const choice = task.choice ?? choiceFromModel(task.model, task.effort);
  const title = t(choice === "custom" ? "model.custom" : `model.${choice}`);
  return (
    <>
      <span className="k">{title}</span>
      <span className="v">{`${nameFromId(task.model)} · ${effortWord(task.effort).toLocaleLowerCase(lang)}`}</span>
    </>
  );
}

/**
 * The models on offer, for a picker. A new picker starts with the ones loaded last, since Home mounts the picker anew at
 * every visit and the lists take seconds to read. `load` reads them again, as each opening of a menu does, since an AI
 * may have been signed in or out since; a call that fails keeps the lists already loaded.
 */
function useChoices(api: TostWorkApi, level: Level) {
  const [loaded, setChoices] = useState<ModelChoices | null>(lastModelChoices);
  // The main process already limits the lists to the level. This covers the ones remembered from before it changed.
  const choices = useMemo(() => loaded && limitChoices(loaded, level), [loaded, level]);
  const load = useCallback(
    () =>
      api.models.choices().then(
        (loaded) => {
          rememberModelChoices(loaded);
          setChoices(loaded);
        },
        () => {
          // Nothing to show for the failure: the lists on screen are the last ones that loaded, and the next call tries again.
        },
      ),
    [api],
  );
  useEffect(() => {
    void load();
  }, [load]);
  return { choices, load };
}

/**
 * How a pick reads: the choice's name, or the model's for one picked from the full list, and the line behind it. An
 * explicit pick that no longer runs as picked (its AI signed out, its model gone) is `stale`: it starts on the default
 * AI's middle choice, so `choice` and `line` say that.
 */
function usePickText(choices: ModelChoices | null, level: Level) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const effortWord = useEffortWord();
  const list = (choices?.lists ?? []).find((l) => l.ai === choices?.ai);
  const presetLine = (preset: Preset) => {
    const resolved = list && resolvePreset(preset, list.provider, list.models);
    return resolved ? { model: modelName(resolved.model), effort: effortWord(resolved.effort) } : null;
  };
  const read = (pick: ModelPick) => {
    const current = choices && pickOn(pick, choices);
    const stale =
      !("preset" in pick) && current !== null && (current.ai !== pick.ai || current.model.id !== pick.model);
    if ("preset" in pick || stale) {
      const preset = "preset" in pick ? pick.preset : "balanced";
      return { current, stale, preset, name: t(`model.${preset}`), effort: null };
    }
    const model =
      current?.model ?? choices?.lists.find((l) => l.ai === pick.ai)?.models.find((m) => m.id === pick.model);
    const effort = current?.effort ?? nearestEffort(pick.effort, effortsFor(level, EFFORTS)) ?? pick.effort;
    return {
      current,
      stale,
      preset: null,
      name: model ? modelName(model) : nameFromId(pick.model),
      effort: effortWord(effort),
    };
  };
  const lower = (word: string) => word.toLocaleLowerCase(lang);
  return { read, presetLine, effortWord, lower };
}

/**
 * The AI and model a new task runs on, under the task box: three plain choices, each with a model and reasoning level
 * behind it, and "Choose the model…" for the full list. Each choice names the model behind it, at every level.
 */
export function ModelPicker({
  api,
  pick,
  level,
  onChange,
  full = true,
  ariaLabel,
}: {
  api: TostWorkApi;
  pick: ModelPick;
  /** The user's level: below Expert the picker never offers "max", even in lists loaded while it was Expert. */
  level: Level;
  onChange: (pick: ModelPick) => void;
  /** Whether "Choose the model…" offers the full list, as the task box does. The Skills box offers it at Expert only. */
  full?: boolean;
  /** What a screen reader calls the picker, when it isn't the task's AI. */
  ariaLabel?: string;
}) {
  const t = useT();
  const { choices, load } = useChoices(api, level);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const { read, presetLine, effortWord, lower } = usePickText(choices, level);
  const modelLine = (preset: Preset) => {
    const line = presetLine(preset);
    return line && `${line.model} · ${lower(line.effort)}`;
  };

  // An explicit pick that no longer runs as picked starts on the default AI's middle choice, so the button says that
  // rather than the old model: the user sees where the task's text will go.
  const shown = read(pick);
  const name = shown.name;
  const label = shown.preset ? (
    <b>{name}</b>
  ) : (
    <>
      <b>{name}</b>
      {` · ${shown.effort}`}
    </>
  );

  return (
    <Menu.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setAll(false);
          void load();
        }
      }}
    >
      <Menu.Trigger className="pick model-pick" aria-label={`${ariaLabel ?? t("model.label")}: ${name}`}>
        {label}
        <Icon name="down" />
      </Menu.Trigger>
      <Menu.Portal>
        {/* Always below the box: when the room is short the popup shrinks (see --available-height) instead of flipping up. */}
        <Menu.Positioner
          side="bottom"
          sideOffset={6}
          align="end"
          collisionAvoidance={{ side: "none", align: "shift", fallbackAxisSide: "none" }}
        >
          <Menu.Popup className={all ? "menu model-menu all" : "menu model-menu"}>
            {all && choices ? (
              <FullList
                choices={choices}
                selected={shown.current}
                effortWord={effortWord}
                back={t("model.back")}
                onBack={() => setAll(false)}
                onPick={onChange}
              />
            ) : (
              <>
                <Menu.RadioGroup
                  value={"preset" in pick ? pick.preset : ""}
                  onValueChange={(value: Preset) => onChange({ preset: value })}
                >
                  <PresetItems modelLine={modelLine} />
                </Menu.RadioGroup>
                {full && <ChooseModel choices={choices} onClick={() => setAll(true)} />}
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** The three choices, each with the model and level behind it, as radio items of the group around them. */
function PresetItems({ modelLine }: { modelLine: (preset: Preset) => string | null }) {
  const t = useT();
  return PRESETS.map((preset) => (
    <Menu.RadioItem key={preset} value={preset} className="menu-item model-item" closeOnClick>
      <Icon name={PRESET_ICON[preset]} className="model-icon" />
      <span className="model-text">
        <b>{t(`model.${preset}`)}</b>
        <span className="model-d">{t(`model.${preset}.d`)}</span>
        {modelLine(preset) && <span className="model-line">{modelLine(preset)}</span>}
      </span>
      <Menu.RadioItemIndicator className="menu-check">
        <Icon name="check" />
      </Menu.RadioItemIndicator>
    </Menu.RadioItem>
  ));
}

/** "Choose the model…", which opens the full list in the same menu, once there is a list to show. */
function ChooseModel({ choices, onClick }: { choices: ModelChoices | null; onClick: () => void }) {
  const t = useT();
  if (!choices || choices.lists.length === 0) return null;
  return (
    <>
      <div className="menu-sep" />
      <Menu.Item className="menu-item model-more" closeOnClick={false} onClick={onClick}>
        <Icon name="chip" />
        {t("model.choose")}
        <Icon name="right" className="menu-check" />
      </Menu.Item>
    </>
  );
}

/** The value of the app's own item, which stands for following the rest of the app. Presets never take it. */
const APP = "app";

/**
 * The project's row "AI for new tasks", which opens the task box's menu with "Same as the rest of the app" first. That
 * item is the default, and says what it runs on now. An AI chosen here that isn't on offer any more (signed out, the
 * course key removed, the model gone) shows in the row with the middle choice new tasks start on instead, as the main
 * process falls back.
 */
export function ProjectAi({
  api,
  pick,
  appPick,
  level,
  onChange,
}: {
  api: TostWorkApi;
  /** The project's own AI, or undefined while it follows the rest of the app. */
  pick: ModelPick | undefined;
  /** The last pick, which the project follows without an AI of its own. */
  appPick: ModelPick;
  level: Level;
  /** The new AI, or null to follow the rest of the app. */
  onChange: (pick: ModelPick | null) => void;
}) {
  const t = useT();
  const { choices, load } = useChoices(api, level);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const { read, presetLine, effortWord, lower } = usePickText(choices, level);
  const modelLine = (preset: Preset) => {
    const line = presetLine(preset);
    return line && `${line.model} · ${lower(line.effort)}`;
  };
  // What a pick reads as in one line: "Thorough · GPT-6.2 Sol · high", or "GPT-6.1 Terra · medium" for a model from
  // the full list. A stale pick names what was picked, from its id, and the row adds what runs instead.
  const textOf = (p: ModelPick) => {
    const shown = read(p);
    if ("preset" in p) {
      const line = modelLine(p.preset);
      return line ? `${shown.name} · ${line}` : shown.name;
    }
    if (shown.stale) return `${nameFromId(p.model)} · ${lower(effortWord(p.effort))}`;
    return `${shown.name} · ${lower(shown.effort ?? "")}`;
  };
  const app = read(appPick);
  // "Balanced · GPT-6.1 Terra": the choice and its model, without the level, as in the mockup.
  const appModel = app.preset && presetLine(app.preset)?.model;
  const now = app.preset ? (appModel ? `${app.name} · ${appModel}` : app.name) : textOf(appPick);
  const stale = pick ? read(pick).stale : false;

  return (
    <Menu.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setAll(false);
          void load();
        }
      }}
    >
      <Menu.Trigger className="setrow press project-ai">
        <Icon name="chip" />
        <span className="grow">
          <span className="k">{t("project.ai")}</span>
          <span className="v">{pick ? textOf(pick) : t("project.aiApp")}</span>
          {stale && <span className="v gone">{t("project.aiGone", { choice: t("model.balanced") })}</span>}
        </span>
        <span className="act">{t("project.aiChange")}</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner
          side="bottom"
          sideOffset={4}
          align="end"
          collisionAvoidance={{ side: "none", align: "shift", fallbackAxisSide: "none" }}
        >
          <Menu.Popup className={all ? "menu model-menu all" : "menu model-menu"}>
            {all && choices ? (
              <FullList
                choices={choices}
                selected={read(pick ?? appPick).current}
                effortWord={effortWord}
                back={t("project.aiBack")}
                onBack={() => setAll(false)}
                onPick={onChange}
              />
            ) : (
              <>
                <Menu.RadioGroup
                  value={!pick ? APP : "preset" in pick ? pick.preset : ""}
                  onValueChange={(value: Preset | typeof APP) => onChange(value === APP ? null : { preset: value })}
                >
                  <Menu.RadioItem value={APP} className="menu-item model-item" closeOnClick>
                    <Icon name="settings-3" className="model-icon" />
                    <span className="model-text">
                      <b>{t("project.aiApp")}</b>
                      <span className="model-d">{t("project.aiApp.d")}</span>
                      <span className="model-line">{t("project.aiNow", { pick: now })}</span>
                    </span>
                    <Menu.RadioItemIndicator className="menu-check">
                      <Icon name="check" />
                    </Menu.RadioItemIndicator>
                  </Menu.RadioItem>
                  <div className="menu-sep" />
                  <PresetItems modelLine={modelLine} />
                </Menu.RadioGroup>
                <ChooseModel choices={choices} onClick={() => setAll(true)} />
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** The full list: the signed-in AIs with their models, and the reasoning level of the model picked. */
function FullList({
  choices,
  selected,
  effortWord,
  back,
  onBack,
  onPick,
}: {
  choices: ModelChoices;
  /** What the task would run on now, a choice of the three included. */
  selected: ReturnType<typeof pickOn>;
  effortWord: (effort: string) => string;
  /** The way back to the choices, as it reads in this menu. */
  back: string;
  onBack: () => void;
  onPick: (pick: ModelPick) => void;
}) {
  const t = useT();
  const sectionName = (ai: string): MessageKey =>
    ai === "chatgpt" ? "ai.chatgpt.short" : ai === "claude" ? "ai.claude.short" : "ai.key.short";
  const efforts = selected ? EFFORTS.filter((e) => selected.model.efforts.includes(e)) : [];
  return (
    <>
      <Menu.Item className="menu-item model-back" closeOnClick={false} onClick={onBack}>
        <Icon name="left" />
        {back}
      </Menu.Item>
      <div className="menu-sep" />
      {/* Only the models scroll: the way back and the reasoning level stay in view. */}
      <Menu.RadioGroup
        className="model-scroll"
        value={selected ? `${selected.ai}|${selected.model.id}` : ""}
        onValueChange={(value: string) => {
          const [ai, id] = value.split("|");
          const model = choices.lists.find((l) => l.ai === ai)?.models.find((m) => m.id === id);
          if (!model || (ai !== "chatgpt" && ai !== "claude" && ai !== "key")) return;
          const effort = nearestEffort(selected?.effort ?? "medium", model.efforts) ?? model.defaultEffort;
          if (effort) onPick({ ai, model: model.id, effort });
        }}
      >
        {choices.lists.map((l) => (
          <div key={l.ai} role="presentation">
            <div className="menu-label">{t(sectionName(l.ai))}</div>
            {newestOfEachFamily(l.models, selected?.ai === l.ai ? selected.model.id : undefined).map((m) => (
              <Menu.RadioItem key={m.id} value={`${l.ai}|${m.id}`} className="menu-item" closeOnClick={false}>
                {modelName(m)}
                <Menu.RadioItemIndicator className="menu-check">
                  <Icon name="check" />
                </Menu.RadioItemIndicator>
              </Menu.RadioItem>
            ))}
          </div>
        ))}
      </Menu.RadioGroup>
      {selected && efforts.length > 0 && (
        <>
          <div className="menu-sep" />
          <div className="menu-label">{t("model.effort")}</div>
          <Menu.RadioGroup
            value={selected.effort}
            className="model-levels"
            onValueChange={(effort: string) => onPick({ ai: selected.ai, model: selected.model.id, effort })}
          >
            {efforts.map((e) => (
              <Menu.RadioItem key={e} value={e} className="model-level" closeOnClick={false}>
                {effortWord(e)}
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </>
      )}
    </>
  );
}
