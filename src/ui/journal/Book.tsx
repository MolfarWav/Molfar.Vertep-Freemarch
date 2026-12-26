// The Journal is a book in the middle of the screen: bookmarks on top for the events, the chronicle,
// the quests, the people the party knows and the world, and pages that turn. On a phone it fills the sheet and scrolls.
import { setTab, useGame } from "@/game/store";
import { translate as t } from "@/lib/i18n";
import { ChronicleTab, EventsTab, PeopleTab } from "@/ui/Panels";
import { QuestsTab } from "@/ui/quests/Quests";
import { WorldTab } from "./WorldTab";
import { Icon, type IconName } from "@/ui/icons";
import { BOOK_TABS, type BookTab } from "./tabs";
import { bookEntries, bookUnseen, isPersonKey, seenLevels } from "@/game/field-book";
import { seenKey } from "@/ui/book/FieldBook";

const LOOK: Record<BookTab, [label: string, icon: IconName]> = {
  log: ["book.events", "journal"],
  chronicle: ["memory.title", "quill"],
  quests: ["nav.quests", "quests"],
  people: ["nav.people", "people"],
  world: ["book.world", "map"],
};

export function Book({ tab, paged, onClose }: { tab: BookTab; paged: boolean; onClose?: () => void }) {
  const g = useGame();
  const jobs = g.st.guild?.board.filter((c: any) => c.taken && !c.done).length ?? 0;
  const written = bookEntries(g.st).filter((e) => isPersonKey(e.key));
  const freshPeople = tab !== "people" && bookUnseen(written, seenLevels(seenKey(g.st)));
  const Page = { log: EventsTab, chronicle: ChronicleTab, quests: QuestsTab, people: PeopleTab, world: WorldTab }[tab];
  return (
    <div className="bk">
      <header className="bk-head">
        <div className="bk-tabs" role="tablist" aria-label={t("log.title")}>
          {BOOK_TABS.map((id) => {
            const [label, icon] = LOOK[id];
            return (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} data-tab={id} title={t(label as any)} onClick={() => setTab(id)}>
                <Icon name={icon} size={18} line />
                <span>{t(label as any)}</span>
                {id === "quests" && jobs > 0 && <b>{jobs}</b>}
                {id === "people" && freshPeople && <i className="km-dot" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        {onClose && <button type="button" className="bk-x" onClick={onClose} aria-label={t("town.close")}><Icon name="close" size={18} /></button>}
      </header>
      <div className="bk-cover">
        <Page key={tab} paged={paged} />
      </div>
    </div>
  );
}
