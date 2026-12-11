const responseTimeout = 2000;
const retryDelay = 500;
const attempts = 3;

export function connectHost({ onJobs, onStatus }) {
  let port, timer, tries = 0, disposed = false;

  function retry() {
    clearTimeout(timer);
    if (disposed) return;
    if (tries >= attempts) {
      onStatus("failed");
      return;
    }
    onStatus("connecting");
    timer = setTimeout(connect, retryDelay);
  }

  function connect() {
    tries++;
    try {
      port = chrome.runtime.connect({ name: "spool-popup" });
    } catch {
      retry();
      return;
    }
    const current = port;
    timer = setTimeout(() => {
      port = null;
      current.disconnect();
      retry();
    }, responseTimeout);
    current.onMessage.addListener(message => {
      if (current !== port || disposed || !Array.isArray(message?.jobs)) return;
      clearTimeout(timer);
      tries = 0;
      onStatus("connected");
      onJobs(message.jobs);
    });
    current.onDisconnect.addListener(() => {
      // Reading lastError suppresses the unhandled warning for a missing worker.
      void chrome.runtime.lastError;
      if (current !== port || disposed) return;
      port = null;
      retry();
    });
  }

  onStatus("connecting");
  connect();
  return () => {
    disposed = true;
    clearTimeout(timer);
    port?.disconnect();
    port = null;
  };
}
