import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { acceptDroppedFiles } from "./components/Composer";
import { keepTabInDialogs, trackKeyboardNav } from "./lib/keyboardNav";
import { Root } from "./Root";
import { Panel } from "./shell/Panel";
import "./styles/app.css";
import "./styles/research.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

trackKeyboardNav();
keepTabInDialogs();
acceptDroppedFiles(document);

createRoot(root).render(
  <StrictMode>
    {/* The menu-bar panel is a window of its own, loaded with #panel. */}
    {location.hash === "#panel" && window.tostWork ? <Panel api={window.tostWork} /> : <Root />}
  </StrictMode>,
);
