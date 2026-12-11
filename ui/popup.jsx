import { locale, t } from "../extension/i18n.js";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Highlight, HighlightItem } from "@animate-ui/react/primitives/effects/highlight";
import { Blur } from "@animate-ui/react/primitives/effects/blur";
import { Dialog } from "@animate-ui/react/primitives/base-ui/dialog";
import { Radio } from "@animate-ui/react/primitives/base-ui/radio";
import { RadioGroup } from "@animate-ui/react/primitives/base-ui/radio-group";
import { Select } from "@animate-ui/react/primitives/base-ui/select";
import { useShouldReduceMotion } from "@animate-ui/react/utils/motion";
import { gsap } from "gsap";
import { qualities, qualityLabel, videoId } from "../extension/video.js";
import { downloadLocations } from "../extension/download-options.js";
import { checkForUpdate } from "../extension/releases.js";
import { command, elapsed, useSpool } from "./use-spool.js";

function Icon({ name }) {
  return <svg aria-hidden="true" focusable="false"><use href={`assets/icons.svg#${name}`} /></svg>;
}

const tween = { type: "tween", duration: 0.24, ease: [0.22, 0.61, 0.36, 1] };

function ChangingLabel({ children }) {
  const reduce = useShouldReduceMotion();
  if (reduce) return <span>{children}</span>;
  return <Blur key={children} asChild initialBlur={2.5} transition={tween}><span>{children}</span></Blur>;
}

function useReveal(value) {
  const element = useRef(null);
  useLayoutEffect(() => {
    if (!element.current) return;
    const motion = gsap.matchMedia();
    motion.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.from(element.current, {
        opacity: 0.3, y: 3, filter: "blur(3px)", duration: 0.28,
        ease: "power2.out", clearProps: "opacity,transform,filter",
      });
    });
    return () => motion.revert();
  }, [value]);
  return element;
}

function Hero({ video, title, detail, onEdit }) {
  const [loaded, setLoaded] = useState(null);
  const id = video?.videoId;
  const heading = useReveal(title);
  const subtitle = useReveal(detail);
  return (
    <section className="hero">
      {id && <img key={id} className="cover" data-loaded={loaded === id} alt="" referrerPolicy="no-referrer"
        src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} onLoad={() => setLoaded(id)}
        onError={({ currentTarget }) => {
          setLoaded(null);
          if (currentTarget.src.endsWith("/hqdefault.jpg")) currentTarget.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
        }} />}
      <div className="hero-info">
        <div className="title-row">
          <h1 ref={heading} className={video ? "video-title" : undefined} title={video?.title}>{title}</h1>
          {onEdit && <button className="icon-button" type="button" onClick={onEdit}
            aria-label={t("editVideoLink")} title={t("editVideoLink")}><Icon name="link" /></button>}
        </div>
        {detail && <p className="hero-detail" ref={subtitle}>{detail}</p>}
      </div>
    </section>
  );
}

function PanelSelect({ id, label, choices, value, disabled, onChange }) {
  return (
    <div className="setting-row">
      <Select.Root id={id} items={Object.fromEntries(choices)} value={value} onValueChange={onChange} disabled={disabled} modal={false}>
        <Select.Label className="field-label"><ChangingLabel>{label}</ChangingLabel></Select.Label>
        <Select.Trigger className="select-trigger">
          <Select.Value /><Icon name="chevron" />
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner className="select-positioner" align="end" sideOffset={6} alignItemWithTrigger={false}>
            <Select.Popup className="select-popup" transition={tween}>
              <Select.List className="select-list">
                {choices.map(([key, text]) => (
                  <Select.Item key={key} value={key} className="select-option">
                    <Select.ItemText>{text}</Select.ItemText>
                    <Select.ItemIndicator className="option-check" animation="draw" transition={tween}><Icon name="check" /></Select.ItemIndicator>
                  </Select.Item>
                ))}
              </Select.List>
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}

function Options({ preferences, disabled, onChange }) {
  const { format } = preferences;
  return (
    <div className="options">
      <div role="group" aria-labelledby="format-label">
        <p className="field-label" id="format-label">{t("fileFormat")}</p>
        <Highlight mode="parent" controlledItems value={format} click={false}
          transition={tween} className="format-highlight" containerClassName="format-switch">
          {Object.keys(qualities).map(type => (
            <HighlightItem key={type} value={type} asChild>
              <button type="button" data-format={type} aria-pressed={format === type}
                aria-label={`${type.toUpperCase()} ${type === "mp4" ? t("video") : t("audio")}`}
                disabled={disabled} onClick={() => onChange({ ...preferences, format: type })}>
                <Icon name={type === "mp4" ? "video" : "audio"} />{type.toUpperCase()}
              </button>
            </HighlightItem>
          ))}
        </Highlight>
      </div>
      <PanelSelect key={format} id="quality" label={format === "mp4" ? t("videoQuality") : t("audioQuality")}
        value={preferences[format]} choices={qualities[format]} disabled={disabled}
        onChange={value => onChange({ ...preferences, [format]: value })} />
    </div>
  );
}

function Notice({ notice, onDismiss }) {
  const element = useReveal(notice);
  return (
    <div ref={element} className="notice" role="status" data-error={!!notice.error}>
      <div><strong>{notice.title}</strong>{notice.detail && <p>{notice.detail}</p>}</div>
      <button className="icon-button" onClick={onDismiss} aria-label={t("dismiss")}><Icon name="close" /></button>
    </div>
  );
}

function AutomaticUpdates() {
  const label = useId();
  const description = useId();
  const [setting, setSetting] = useState(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(true);
  const saving = useRef(false);

  useEffect(() => {
    let mounted = true;
    command("updateSettings")
      .then(value => { if (mounted) setSetting(value); })
      .catch(() => { if (mounted) setError(true); })
      .finally(() => { if (mounted) setBusy(false); });
    return () => { mounted = false; };
  }, []);

  async function toggle() {
    if (!setting?.supported || busy || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(false);
    try {
      setSetting(await command("setAutomaticUpdates", { enabled: !setting.enabled }));
    } catch {
      setError(true);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="automatic-updates">
      <div>
        <p id={label} className="field-label">{t("automaticUpdates")}</p>
        <p id={description} className="settings-detail" aria-live="polite">
          {t(error ? "automaticUpdatesFailed" : setting?.supported === false
            ? "automaticUpdatesRequiresSetup" : "automaticUpdatesDescription")}
        </p>
      </div>
      <button className="update-switch" type="button" role="switch"
        aria-checked={Boolean(setting?.enabled)} aria-labelledby={label} aria-describedby={description}
        aria-disabled={busy || !setting?.supported} onClick={toggle}>
        <span />
      </button>
    </div>
  );
}

function Settings({ open, onOpenChange, spool }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger className="icon-button settings-toggle" aria-label={t("settings")} title={t("settings")}>
        <Icon name="sliders" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="settings-backdrop" transition={tween} />
        <Dialog.Popup className="settings-dialog" from="bottom" transition={tween}>
          <div className="settings-heading">
            <Dialog.Title>{t("settings")}</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label={t("closeSettings")}><Icon name="close" /></Dialog.Close>
          </div>
          <p className="field-label" id="location-label">{t("downloadLocation")}</p>
          <RadioGroup className="location-options" aria-labelledby="location-label" disabled={!spool.ready}
            value={spool.downloadLocation} onValueChange={spool.rememberLocation}>
            {downloadLocations.map(([key, label]) => (
              <Radio.Root key={key} value={key} className="location-choice" render={<button />} nativeButton>
                {t(label)}<Radio.Indicator className="location-check" transition={tween}><Icon name="check" /></Radio.Indicator>
              </Radio.Root>
            ))}
          </RadioGroup>
          {open && <AutomaticUpdates />}
          {open && spool.notice && <Notice notice={spool.notice} onDismiss={spool.dismiss} />}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Progress({ job, onCancel }) {
  return (
    <section className="progress-panel">
      <div className="progress-title">
        <strong id="stage" role="status"><ChangingLabel>{t(job.stage) || t("working")}</ChangingLabel></strong>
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [update, setUpdate] = useState(null);
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState("");
  const [invalid, setInvalid] = useState(false);
  const input = useRef(null);
  const primary = useRef(null);
  const main = useReveal(history);
  const { active, preferences, selected } = spool;
  const entering = !active && (editing || !selected);
  const video = active || (entering ? null : selected);
  const busy = !!active || spool.pending || !spool.ready || !spool.connected;
  const format = active?.format || preferences.format;
  const title = video?.title || (format === "mp3" ? t("saveAudio") : t("saveVideo"));

  const detail = active ? [active.format.toUpperCase(), qualityLabel(active.format, active.quality)].join(" · ") : video?.channel;

  useEffect(() => {
    let mounted = true;
    checkForUpdate().then(available => { if (mounted) setUpdate(available); });
    return () => { mounted = false; };
  }, []);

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
    spool.changeNoticeScope("download");
    setHistory(false);
    setEditing(false);
    setInvalid(false);
    spool.retry(job);
  }
  return (
    <div className="app">
      <header>
        <div className="brand"><img src="assets/icon-48.png" alt="" />Spool</div>
        <div className="header-actions">
          {!history && <Settings open={settingsOpen} spool={spool} onOpenChange={open => {
            spool.changeNoticeScope(open ? "settings" : "download");
            setSettingsOpen(open);
          }} />}
          <button className="history-toggle" aria-expanded={history} aria-controls="popup-view" onClick={() => {
            spool.changeNoticeScope(history ? "download" : "history");
            setHistory(!history);
          }}>
            <Icon name={history ? "back" : "history"} /><ChangingLabel>{history ? t("back") : t("history")}</ChangingLabel>
          </button>
        </div>
      </header>
      <main key={history ? "history" : "download"} ref={main} id="popup-view">
        {history ? <History jobs={spool.jobs} busy={busy} onRetry={retry} /> : (
          <>
            {update && <a className="update-link" href={update.url} target="_blank" rel="noopener noreferrer">
              {t("updateAvailable", update.version)}<Icon name="external" />
            </a>}
            <Hero video={video} title={title} detail={detail} onEdit={!active && !entering ? editLink : undefined} />
            {active ? <Progress job={active} onCancel={spool.cancel} /> : (
              <>
                {entering && (
                  <form className="source-field" onSubmit={e => { e.preventDefault(); if (applyLink()) requestAnimationFrame(() => primary.current?.focus()); }}>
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
                )}
                <Options preferences={preferences} disabled={busy} onChange={spool.remember} />
              </>
            )}
          </>
        )}
      </main>
      {!settingsOpen && spool.notice && <div className="toast"><Notice notice={spool.notice} onDismiss={spool.dismiss} /></div>}
      <footer>
        {spool.connection === "failed" ? (
          <button className="primary" onClick={spool.reconnect} title={t("hostConnectionFailed")}>
            <ChangingLabel>{t("reconnect")}</ChangingLabel>
          </button>
        ) : !history && !active && <button id="primary" className="primary" ref={primary} disabled={busy}
          onClick={() => spool.start(entering ? applyLink() : selected)}>
          <Icon name="down" /><ChangingLabel>{spool.pending ? t("pending") : t(spool.connected ? "download" : "connecting")}</ChangingLabel>
        </button>}
        <button className={history || active ? "folder labeled" : "folder"} disabled={!spool.connected}
          onClick={spool.folder} title={t("folder")} aria-label={t("folder")}>
          <Icon name="folder" />{(history || active) && t("folder")}
        </button>
      </footer>
    </div>
  );
}

document.documentElement.lang = locale;
document.title = t("popupTitle");
createRoot(document.getElementById("root")).render(<Popup />);
