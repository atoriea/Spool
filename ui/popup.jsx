import { locale, t } from "../extension/i18n.js";
import { useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Highlight, HighlightItem } from "@animate-ui/react/primitives/effects/highlight";
import { gsap } from "gsap";
import { qualities, qualityLabel, videoId } from "../extension/video.js";
import { elapsed, useSpool } from "./use-spool.js";

function Icon({ name }) {
  return <svg aria-hidden="true" focusable="false"><use href={`assets/icons.svg#${name}`} /></svg>;
}

function Reel({ video, running }) {
  const spindle = useRef(null);
  const [failed, setFailed] = useState(null);
  const hasCover = video && failed !== video.videoId;
  useLayoutEffect(() => {
    if (!running) return;
    const motion = gsap.matchMedia();
    motion.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.to(spindle.current, { rotation: "+=360", repeat: -1, duration: 5, ease: "none" });
    });
    return () => motion.revert();
  }, [running]);
  return (
    <div className="media-art" data-cover={Boolean(hasCover)} aria-hidden="true">
      <div className="reel-shadow" />
      <div className="reel">
        <div className="reel-face">
          <div className="spindle" ref={spindle}>
            <i className="port" /><i className="port" /><i className="port" />
            <i className="hub" />
          </div>
        </div>
      </div>
      {hasCover && <img key={video.videoId} className="cover" alt="" referrerPolicy="no-referrer"
        src={`https://i.ytimg.com/vi/${video.videoId}/mqdefault.jpg`} onError={() => setFailed(video.videoId)} />}
    </div>
  );
}

function Options({ preferences, disabled, onChange }) {
  const { format } = preferences;
  return (
    <div className="options">
      <div role="group" aria-label={t("fileFormat")} className="format-track">
        <Highlight mode="parent" controlledItems value={format} click={false}
          className="format-highlight" containerClassName="format-switch">
          {Object.keys(qualities).map(type => (
            <HighlightItem key={type} value={type} asChild>
              <button type="button" data-format={type} aria-pressed={format === type}
                disabled={disabled} onClick={() => onChange({ ...preferences, format: type })}>
                <Icon name={type === "mp4" ? "video" : "audio"} />
                {type === "mp4" ? t("video") : t("audio")} <small>{type.toUpperCase()}</small>
              </button>
            </HighlightItem>
          ))}
        </Highlight>
      </div>
      <div className="quality-row">
        <label htmlFor="quality"><Icon name="sliders" />{format === "mp4" ? t("videoQuality") : t("audioQuality")}</label>
        <div className="select-wrap">
          <select id="quality" disabled={disabled} value={preferences[format]}
            onChange={e => onChange({ ...preferences, [format]: e.target.value })}>
            {qualities[format].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <Icon name="chevron" />
        </div>
      </div>
    </div>
  );
}

function Progress({ job, onCancel }) {
  return (
    <section className="progress-panel">
      <div className="progress-title">
        <strong id="stage" role="status">{t(job.stage) || t("working")}</strong>
        <span>{job.percent != null && job.percent + "%"}</span>
      </div>
      <progress aria-labelledby="stage" value={job.percent ?? undefined} max="100" />
      <div className="progress-bottom">
        <span>{t("background")}</span><button className="quiet-pill" onClick={onCancel}>{t("cancel")}</button>
      </div>
    </section>
  );
}

function History({ jobs, busy, onRetry }) {
  return (
    <section className="history">
      <h1>{t("history")}</h1>
      {jobs.length === 0 ? (
        <div className="empty"><span className="empty-icon"><Icon name="history" /></span><p>{t("noHistory")}</p></div>
      ) : (
        <ol className="job-list" aria-label={t("recent")}>
          {jobs.map(job => (
            <li key={job.id}>
              <span className="job-icon"><Icon name={job.format === "mp3" ? "audio" : "video"} /></span>
              <div className="job-info">
                <h2>{job.title}</h2>
                <p>{[job.format.toUpperCase(), qualityLabel(job.format, job.quality), job.publisher,
                  Number.isFinite(job.elapsedMs) && elapsed(job.elapsedMs)].filter(Boolean).join(" · ")}</p>
                <p><span className="job-status" data-status={job.status}>{t(job.status)}</span> · {new Date(job.created).toLocaleDateString(locale)}</p>
                {job.status === "error" && <p className="error">{job.message}</p>}
                {(job.status === "error" || job.status === "cancelled") &&
                  <button className="quiet-pill retry" disabled={busy} onClick={() => onRetry(job)}>{t("retry")}</button>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Popup() {
  const spool = useSpool();
  const [history, setHistory] = useState(false);
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState("");
  const [invalid, setInvalid] = useState(false);
  const input = useRef(null);
  const primary = useRef(null);
  const main = useRef(null);
  const { active, preferences, selected } = spool;
  const entering = !active && (editing || !selected);
  const video = active || (entering ? null : selected);
  const busy = !!active || spool.pending || !spool.ready;
  const format = active?.format || preferences.format;
  const title = video?.title || (format === "mp3" ? t("saveAudio") : t("saveVideo"));

  useLayoutEffect(() => {
    const motion = gsap.matchMedia();
    motion.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.from(main.current, { y: 5, opacity: 0.6, duration: 0.25, ease: "power2.out", clearProps: "transform,opacity" });
    });
    return () => motion.revert();
  }, [history]);

  function applyLink() {
    const value = url.trim();
    const id = videoId(value.includes("://") ? value : "https://" + value);
    if (!id) {
      setInvalid(true);
      input.current?.focus();
      return null;
    }
    const next = selected?.videoId === id ? selected : { videoId: id, title: t("youtubeVideo") };
    spool.choose(next);
    setEditing(false);
    setInvalid(false);
    return next;
  }
  function editLink() {
    setUrl(selected ? "https://youtu.be/" + selected.videoId : "");
    setEditing(true);
    setInvalid(false);
    requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); });
  }
  function retry(job) {
    setHistory(false);
    setEditing(false);
    setInvalid(false);
    spool.retry(job);
  }
  return (
    <div className="app">
      <header>
        <div className="brand"><span className="brand-mark" aria-hidden="true"><i /><i /></span>Spool</div>
        <button className="history-toggle" aria-expanded={history} aria-controls="popup-view" onClick={() => setHistory(!history)}>
          <Icon name={history ? "back" : "history"} />{history ? t("back") : t("history")}
        </button>
      </header>
      <main ref={main} id="popup-view">
        {history ? <History jobs={spool.jobs} busy={busy} onRetry={retry} /> : (
          <>
            <section className="hero">
              <div className="hero-info">
                <button className="platform" onClick={spool.youtube} aria-label={t("openYoutube")} title={t("openYoutube")}>YouTube <Icon name="external" /></button>
                <h1 className={video ? "video-title" : ""} title={video?.title}>{title}</h1>
                {video && <p className="hero-detail">{active ? [active.format.toUpperCase(), qualityLabel(active.format, active.quality)].join(" · ") : selected?.channel}</p>}
              </div>
              <Reel video={video} running={!!active} />
            </section>
            {active ? <Progress job={active} onCancel={spool.cancel} /> : (
              <>
                {entering ? (
                  <form onSubmit={e => { e.preventDefault(); if (applyLink()) requestAnimationFrame(() => primary.current?.focus()); }}>
                    <div className="url-field" data-invalid={invalid}>
                      <Icon name="link" />
                      <input id="url" ref={input} aria-label={t("youtubeLink")} inputMode="url" autoComplete="off" spellCheck={false}
                        placeholder={t("pasteLink")} aria-invalid={invalid} aria-describedby={invalid ? "link-error" : undefined}
                        value={url} onChange={e => { spool.sourceTouched.current = true; setUrl(e.target.value); setInvalid(false); }} />
                      {editing && selected && <button type="button" className="clear-edit" title={t("cancelEdit")} aria-label={t("cancelEdit")}
                        onClick={() => { setEditing(false); setInvalid(false); }}><Icon name="close" /></button>}
                      {url.trim() && <button className="apply-link" type="submit">{t("apply")}</button>}
                    </div>
                    {invalid && <p id="link-error" className="error" role="alert">{t("invalidLink")}</p>}
                  </form>
                ) : (
                  <button className="source-row" onClick={editLink} aria-label={t("editVideoLink")}>
                    <Icon name="link" /><span>youtu.be/{selected.videoId}</span><strong>{t("editLink")}</strong>
                  </button>
                )}
                <Options preferences={preferences} disabled={busy} onChange={spool.remember} />
              </>
            )}
          </>
        )}
        {spool.notice && <div className="notice" role="status" data-error={!!spool.notice.error}>
          <div><strong>{spool.notice.title}</strong><p>{spool.notice.detail}</p></div>
          <button className="icon-button" onClick={spool.dismiss} aria-label={t("dismiss")}><Icon name="close" /></button>
        </div>}
        <footer>
          {!history && !active && <button id="primary" className="primary" ref={primary} disabled={busy}
            onClick={() => spool.start(entering ? applyLink() : selected)}>
            <Icon name="down" />{spool.pending ? t("pending") : t("download")}
          </button>}
          <button className={history || active ? "folder labeled" : "folder"} onClick={spool.folder} title={t("folder")} aria-label={t("folder")}>
            <Icon name="folder" />{(history || active) && t("folder")}
          </button>
        </footer>
      </main>
    </div>
  );
}

document.documentElement.lang = locale;
document.title = t("popupTitle");
createRoot(document.getElementById("root")).render(<Popup />);
