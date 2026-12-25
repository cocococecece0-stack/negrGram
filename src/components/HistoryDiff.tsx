import { useText } from "../workspace/useText";
import { body, type TD } from "../store/useAppStore";
import { versionDiff } from "../privacy/diff";
export function HistoryDiff({ history }: { history: TD[] }) {
  const t = useText();
  return (
    <>
      <h2>{t("aVersions")}</h2>
      {!history.length && <p>{t("aNoVersions")}</p>}
      {history.map((m, i) => {
        const before = body(m.content),
          after = m.after
            ? body(m.after)
            : i > 0
              ? body(history[i - 1].content)
              : undefined;
        const d = after !== undefined ? versionDiff(before, after) : null;
        return (
          <article key={i}>
            <small>
              {new Date(m.at * 1000).toLocaleString()} · {t("aLocal")}
            </small>
            <div style={{ whiteSpace: "pre-wrap" }}>
              {d ? (
                <>
                  {d.prefix}
                  <del>{d.removed}</del>
                  <ins>{d.added}</ins>
                  {d.suffix}
                </>
              ) : (
                before
              )}
            </div>
          </article>
        );
      })}
    </>
  );
}
