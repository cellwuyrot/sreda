import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadTrustTunnelProfile } from "@/lib/trustTunnelProfileDownload";

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("TrustTunnel profile file", () => {
  it("saves an unmodified UTF-8 TOML blob with a fixed filename and cleans up", async () => {
    vi.useFakeTimers();
    const create = vi.fn().mockReturnValue("blob:fixture");
    const revoke = vi.fn();
    vi.stubGlobal("URL", { createObjectURL: create, revokeObjectURL: revoke });
    let name = "", href = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function(this: HTMLAnchorElement) {
      name = this.download; href = this.href;
    });
    downloadTrustTunnelProfile("test = \"fixture\"\n");
    expect(name).toBe("trusttunnel.toml");
    expect(href).toBe("blob:fixture");
    const blob = create.mock.calls[0][0] as Blob;
    expect(blob.type).toBe("application/toml;charset=utf-8");
    expect(document.querySelector('a[download="trusttunnel.toml"]')).toBeNull();
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(revoke).toHaveBeenCalledWith("blob:fixture");
  });
});
