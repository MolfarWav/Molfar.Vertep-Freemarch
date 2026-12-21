// first: other modules read storage as they load
import "@/lib/move-keys";
import { createRoot } from "react-dom/client";
import "./styles.css";
import "@/ui/battle/battle.css";
import "@/ui/barks.css";
import "@/ui/model-settings.css";
import "@/ui/dex/dex.css";
import "@/ui/hero/hero.css";
import "@/ui/plates.css";
import "@/ui/camp/camp.css";
import "@/ui/people.css";
import "@/ui/talk/talk.css";
import "@/ui/enc/enc.css";
import "@/ui/journal/journal.css";
import "@/ui/quests/quests.css";
import "@/ui/book/book.css";
import { App } from "@/ui/App";
import { boot } from "@/game/store";
import { followShellLanguage } from "@/lib/i18n";
import { applyTheme, followShell, initialTheme } from "@/lib/theme";

applyTheme(initialTheme());
followShell();
followShellLanguage();
void boot();
createRoot(document.getElementById("app")!).render(<App />);
