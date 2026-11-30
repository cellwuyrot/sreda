/** Save only on explicit user action. The profile contains a reusable password. */
export function downloadTrustTunnelProfile(config: string): void {
  const blob = new Blob([config], { type: "application/toml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = "trusttunnel.toml";
    link.rel = "noopener";
    document.body.appendChild(link);
    try { link.click(); } finally { link.remove(); }
  } finally {
    // Keep the URL alive long enough for browsers to start their download.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
