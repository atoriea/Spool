export const downloadLocations = [
  ["spool", "spoolFolder"],
  ["default", "chromeFolder"],
  ["ask", "askLocation"],
];

export const defaultDownloadLocation = "spool";

export function normalizeDownloadLocation(location) {
  return downloadLocations.some(([key]) => key === location) ? location : defaultDownloadLocation;
}

export function downloadOptions(job, url) {
  const downloadLocation = normalizeDownloadLocation(job.downloadLocation);
  let title = job.title
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 110)
    .replace(/[. ]+$/, "") || "YouTube";
  // Windows reserves these names even when followed by a file extension.
  if (/^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\s*\.|$)/i.test(title)) title = "_" + title;
  const folder = downloadLocation === "spool" ? "Spool/" : "";
  return {
    url,
    filename: folder + title + "." + job.format,
    conflictAction: "uniquify",
    ...(downloadLocation === "ask" && { saveAs: true }),
  };
}
