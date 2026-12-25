import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { CheckCheck, Focus, Pin, PanelTop, X } from "lucide-react";
import { ids } from "./model";
import { get, update } from "../store/useAppStore";
import { useText } from "./useText";
export const menuAt = (x: number, y: number) => ({
  left: Math.max(5, Math.min(x, window.innerWidth - 220)),
  top: Math.max(5, Math.min(y, window.innerHeight - 230)),
});
export interface MenuTarget {
  left: number;
  top: number;
  chat: number;
}
export function SelectionTools({
  selected,
  close,
  menu,
  showMenu,
  toggle,
}: {
  selected: number[];
  close: () => void;
  menu: MenuTarget | null;
  showMenu: (v: MenuTarget | null) => void;
  toggle: (id: number) => void;
}) {
  const t = useText(),
    ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu && !selected.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (menu) showMenu(null);
        else close();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (menu && !ref.current?.contains(e.target as Node)) showMenu(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [menu, selected.length, showMenu, close]);
  const targets =
    menu && !selected.includes(menu.chat) ? [menu.chat] : selected;
  const batch = (key: string, remove = false) => {
    const all = ids(get().settings[key]);
    update(
      key,
      remove
        ? all.filter((id) => !targets.includes(id))
        : ids([...targets, ...all]),
    );
    close();
  };
  const pinned =
    targets.length > 0 &&
    targets.every((id) => ids(get().settings.pins).includes(id));
  const actions = (
    <>
      <button
        title={t(pinned ? "unpinLocal" : "pinLocal")}
        onClick={() => batch("pins", pinned)}
      >
        <Pin size={15} />
        {menu ? t(pinned ? "unpinLocal" : "pinLocal") : null}
      </button>
      <button title={t("bulkTabs")} onClick={() => batch("workspaceTabs")}>
        <PanelTop size={15} />
        {menu ? t("bulkTabs") : null}
      </button>
      <button title={t("focusAdd")} onClick={() => batch("focusAllowed")}>
        <Focus size={15} />
        {menu ? t("focusAdd") : null}
      </button>
    </>
  );
  return (
    <>
      {!!selected.length && (
        <div className="selection-bar">
          <b>
            {t("selected")}: {selected.length}
          </b>
          {!menu && actions}
          <button title={t("cancel")} onClick={close}>
            <X size={15} />
          </button>
        </div>
      )}
      {menu &&
        createPortal(
          <div
            className="ws-context-menu"
            role="group"
            aria-label={t("actions")}
            ref={ref}
            style={{ left: menu.left, top: menu.top }}
          >
            <button
              autoFocus
              onClick={() => {
                toggle(menu.chat);
                showMenu(null);
              }}
            >
              <CheckCheck size={15} />
              {t("pick")}
            </button>
            {actions}
          </div>,
          document.body,
        )}
    </>
  );
}
