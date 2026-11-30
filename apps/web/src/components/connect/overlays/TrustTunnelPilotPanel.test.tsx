import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
const exportControls = vi.hoisted(() => ({ shell: false, desktop: false, download: vi.fn() }));
vi.mock("@/lib/shell", () => ({ isAndroidShell: () => exportControls.shell }));
vi.mock("@/lib/desktop", () => ({ isDesktop: () => exportControls.desktop }));
vi.mock("@/lib/trustTunnelProfileDownload", () => ({ downloadTrustTunnelProfile: exportControls.download }));
const controls = vi.hoisted(() => ({ bridge: true, status: vi.fn(), up: vi.fn(), down: vi.fn(), other: vi.fn(), advancedSettings: undefined as undefined | ReturnType<typeof vi.fn> }));
vi.mock('@/lib/trustTunnelClient', () => ({ getTrustTunnelEngine: () => controls.bridge ? controls : null }));
vi.mock('@/lib/vpnBridge', () => ({ getVpnBridge: () => ({ status: controls.other, down: vi.fn().mockResolvedValue({ state: 'off' }) }) }));
import TrustTunnelPilotPanel from './TrustTunnelPilotPanel';

beforeEach(() => {
  controls.bridge = true; controls.advancedSettings = undefined; exportControls.shell = false; exportControls.desktop = false; vi.clearAllMocks();
  controls.status.mockResolvedValue({ state: 'off', error: null, confirmed: false });
  controls.up.mockResolvedValue({ state: 'on', error: null, confirmed: false });
  controls.down.mockResolvedValue({ state: 'off', error: null, confirmed: false });
  controls.other.mockResolvedValue({ state: 'off' });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function responses(access: object, applied = true) {
  let currentAccess = { ...access } as Record<string, unknown>;
  const fn = vi.fn(async (url: unknown, init?: RequestInit) => {
    if (String(url).endsWith('/config')) {
      currentAccess = { ...currentAccess, enabled: true, applied };
      return { ok: true, json: async () => applied
        ? { config: 'FAKE-PRIVATE-PROFILE', applied: true }
        : { applied: false } };
    }
    return { ok: true, json: async () => currentAccess };
  });
  vi.stubGlobal('fetch', fn); return fn;
}
const ready = { activeProvider: 'TRUSTTUNNEL', selected: true, serviceEnabled: true, available: true, eligible: true, enabled: true, applied: true, planLabel: 'Premium' };

describe('TrustTunnel subscriber panel', () => {
  it('renders project provider status without exposing profiles or technical credentials', async () => {
    responses(ready); const view = render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    expect(await screen.findByText('Надёжное соединение')).toBeTruthy();
    expect(await screen.findByText('Premium')).toBeTruthy();
    const dialog = screen.getByRole('dialog', { name: 'Надёжное соединение' });
    expect(dialog.className).toContain('h-full min-h-full');
    expect(dialog.className).toContain('p-6');
    expect(screen.getByRole('button', { name: 'Подключить надёжное соединение' }).className).toContain('h-28 w-28');
    expect(view.container.textContent).not.toContain('FAKE-PRIVATE-PROFILE');
    expect(view.container.textContent).not.toContain('password =');
    expect(view.container.textContent).not.toMatch(/password|HTTP\/2|gateway|endpoint/i);
  });

  it('provisions a first-time entitled user, then waits for Endpoint ACK without receiving a profile', async () => {
    const fetch = responses({ ...ready, enabled: false, applied: false }, false);
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    const power = await screen.findByRole('button', { name: 'Подключить надёжное соединение' });
    // The button is rendered before the asynchronous status checks complete.
    // Wait for readiness, not just for the button to exist.
    await waitFor(() => expect((power as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(power);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/vpn/trusttunnel/config', expect.objectContaining({ method: 'POST' })));
    expect(await screen.findByText('Ожидаем применение на сервере')).toBeTruthy();
    expect(controls.up).not.toHaveBeenCalled();
    expect((power as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps first-time connection disabled until the other VPN status is known', async () => {
    let resolveOther!: (value: { state: string }) => void;
    controls.other.mockImplementationOnce(() => new Promise(resolve => { resolveOther = resolve; }));
    const fetch = responses({ ...ready, enabled: false, applied: false }, false);
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    const power = await screen.findByRole('button', { name: 'Подключить надёжное соединение' });
    await screen.findByText('Не удалось проверить другое соединение');
    expect((power as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(power);
    expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/config'))).toBe(false);
    resolveOther({ state: 'off' });
    await waitFor(() => expect((power as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(power);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/vpn/trusttunnel/config', expect.objectContaining({ method: 'POST' })));
    expect(controls.up).not.toHaveBeenCalled();
  });

  it('connects only when the endpoint has applied the account', async () => {
    const fetch = responses(ready); render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Подключить надёжное соединение' }));
    await waitFor(() => expect(controls.up).toHaveBeenCalledWith('FAKE-PRIVATE-PROFILE'));
    expect(fetch).toHaveBeenCalledWith('/api/vpn/trusttunnel/config', expect.objectContaining({ method: 'POST' }));
    expect(fetch.mock.calls.some((call) => String(call[0]).endsWith('/config'))).toBe(true);
  });

  it('does not describe a Windows SCM service as a confirmed tunnel', async () => {
    controls.status.mockResolvedValue({ state: 'on', error: null, confirmed: false });
    responses(ready); render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    expect(await screen.findByText('Служба TrustTunnel запущена')).toBeTruthy();
    expect(screen.getByText(/Прохождение трафика через VPN отдельно не проверено/)).toBeTruthy();
    const power = screen.getByRole('button', { name: 'Отключить надёжное соединение' });
    expect(power.getAttribute('aria-pressed')).toBe('true');
    expect(power.className).toContain('bg-emerald-500');
  });


  it('shows a running service even if the access API is unavailable', async () => {
    controls.status.mockResolvedValue({ state: 'on', error: null, confirmed: false });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    expect(await screen.findByText('Служба TrustTunnel запущена')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Отключить надёжное соединение' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('clears a stale launch error when a later probe sees the running service', async () => {
    responses(ready);
    controls.up.mockRejectedValueOnce(new Error('Сбой запуска'));
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Подключить надёжное соединение' }));
    expect(await screen.findByText('Сбой запуска')).toBeTruthy();
    controls.status.mockResolvedValue({ state: 'on', error: null, confirmed: false });
    expect(await screen.findByText('Служба TrustTunnel запущена', {}, { timeout: 7000 })).toBeTruthy();
    expect(screen.queryByText('Сбой запуска')).toBeNull();
  }, 10000);

  it('shows a sanitized native admission-policy error without exposing the profile', async () => {
    responses(ready);
    controls.up.mockRejectedValueOnce(new Error('VPN заблокирован локальной политикой этой сборки'));
    const view = render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    const power = await screen.findByRole('button', { name: 'Подключить надёжное соединение' });
    await waitFor(() => expect((power as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(power);
    expect(await screen.findByText('VPN заблокирован локальной политикой этой сборки')).toBeTruthy();
    expect(view.container.textContent).not.toContain('FAKE-PRIVATE-PROFILE');
  });

  it('describes an Android engine connection reported as CONNECTED', async () => {
    controls.status.mockResolvedValue({ state: 'on', error: null, confirmed: true });
    responses(ready); render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    expect(await screen.findByText('Клиент подтвердил соединение')).toBeTruthy();
  });

  it('asks to switch off the other connection when it is active', async () => {
    controls.other.mockResolvedValue({ state: 'on' });
    responses(ready); render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    expect(await screen.findByText('Сначала отключите другое подключение')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Отключить другое соединение/ })).toBeTruthy();
  });

  it('shows the shared service toggle when the admin has disabled the service', async () => {
    responses({ ...ready, serviceEnabled: false });
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    expect(await screen.findByText('Сервис отключён администратором')).toBeTruthy();
  });

  it('renders a clear project-wide provider mismatch', async () => {
    responses({ ...ready, selected: false, activeProvider: 'AMNEZIAWG', available: false });
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    expect(await screen.findByText('Эта технология сейчас не выбрана для проекта')).toBeTruthy();
  });
});

describe('profile recovery', () => {
  it('stops the local service before explicitly revoking the account', async () => {
    const fetch = responses(ready); vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Отозвать профиль' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/vpn/trusttunnel/config', expect.objectContaining({ method: 'DELETE' })));
    expect(controls.down).toHaveBeenCalled();
    expect(controls.down.mock.invocationCallOrder[0]).toBeLessThan(fetch.mock.invocationCallOrder[1]);
  });
  it('does not revoke when local disconnect fails', async () => {
    const fetch = responses(ready); vi.spyOn(window, 'confirm').mockReturnValue(true);
    controls.down.mockResolvedValue({ state: 'error', error: 'Отказано' });
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Отозвать профиль' }));
    expect(await screen.findByText(/Не удалось отключить соединение на устройстве/)).toBeTruthy();
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
  });
  it('offers local disconnect even when access is unavailable and service status is an error', async () => {
    controls.status.mockResolvedValue({ state: 'error', error: 'Служба остановлена' });
    responses({ ...ready, available: false }); render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Отключить TrustTunnel' }));
    await waitFor(() => expect(controls.down).toHaveBeenCalled());
  });
  it('rotates only after user confirmation and local disconnect', async () => {
    const fetch = responses(ready, false); vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Пересоздать профиль' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/vpn/trusttunnel/config', expect.objectContaining({ method: 'POST', body: JSON.stringify({ rotate: true }) })));
    expect(controls.down).toHaveBeenCalled();
    expect(controls.up).not.toHaveBeenCalled();
  });
});

describe('TrustTunnel advanced settings', () => {
  it('opens Android native settings only while the tunnel is off', async () => {
    controls.advancedSettings = vi.fn().mockResolvedValue({ state: 'off', error: null });
    responses(ready); render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    await screen.findByText('Готово к включению');
    fireEvent.click(screen.getByRole('button', { name: 'Расширенные настройки' }));
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать приложения на Android' }));
    await waitFor(() => expect(controls.advancedSettings).toHaveBeenCalledTimes(1));
  });
  it('prevents changing Android settings while the tunnel is running', async () => {
    controls.advancedSettings = vi.fn(); controls.status.mockResolvedValue({ state: 'on', error: null, confirmed: true });
    responses(ready); render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    await screen.findByText('Клиент подтвердил соединение');
    fireEvent.click(screen.getByRole('button', { name: 'Расширенные настройки' }));
    expect((screen.getByRole('button', { name: 'Выбрать приложения на Android' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('does not pretend Windows supports per-app routing', async () => {
    responses(ready); render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    await screen.findByText('Готово к включению');
    fireEvent.click(screen.getByRole('button', { name: 'Расширенные настройки' }));
    expect(screen.getByText(/В текущем клиенте Windows он пока не поддерживается/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Выбрать приложения на Android/ })).toBeNull();
  });
});

describe('TrustTunnel profile export', () => {
  it('exports the applied profile without rotating or connecting the VPN', async () => {
    controls.bridge = false;
    const fetch = responses(ready);
    const view = render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    const button = await screen.findByRole('button', { name: /Скачать профиль TrustTunnel/ });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(exportControls.download).toHaveBeenCalledWith('FAKE-PRIVATE-PROFILE'));
    expect(fetch).toHaveBeenCalledWith('/api/vpn/trusttunnel/config', expect.objectContaining({ method: 'POST', body: '{"rotate":false}' }));
    expect(controls.up).not.toHaveBeenCalled();
    expect(view.container.textContent).not.toContain('FAKE-PRIVATE-PROFILE');
  });
  it('waits for endpoint acknowledgement before saving', async () => {
    controls.bridge = false;
    responses({ ...ready, enabled: false, applied: false }, false);
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    const button = await screen.findByRole('button', { name: /Скачать профиль TrustTunnel/ });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText(/Профиль готовится на сервере/)).toBeTruthy();
    expect(exportControls.download).not.toHaveBeenCalled();
  });
  it('does not request credentials in an unsupported shell', async () => {
    exportControls.shell = true;
    const fetch = responses(ready);
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    const button = await screen.findByRole('button', { name: /Скачать профиль TrustTunnel/ });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText(/Откройте TrioZ в обычном браузере/)).toBeTruthy();
    expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/config'))).toBe(false);
    expect(exportControls.download).not.toHaveBeenCalled();
  });
  it('uses the browser instruction in the desktop shell too', async () => {
    exportControls.desktop = true;
    const fetch = responses(ready);
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    const button = await screen.findByRole('button', { name: /Скачать профиль TrustTunnel/ });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText(/Откройте TrioZ в обычном браузере/)).toBeTruthy();
    expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/config'))).toBe(false);
  });
  it('rejects an applied response without a profile', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: unknown) => String(url).endsWith('/config')
      ? { ok: true, json: async () => ({ applied: true }) } : { ok: true, json: async () => ready }));
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    const button = await screen.findByRole('button', { name: /Скачать профиль TrustTunnel/ });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText(/Не удалось скачать профиль/)).toBeTruthy();
    expect(exportControls.download).not.toHaveBeenCalled();
  });
  it('does not offer issuance without entitlement', async () => {
    responses({ ...ready, eligible: false });
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    await screen.findByText('Нет активного доступа');
    expect((screen.getByRole('button', { name: /Скачать профиль TrustTunnel/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('reports failure without saving a profile', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: unknown) => String(url).endsWith('/config')
      ? { ok: false } : { ok: true, json: async () => ready }));
    render(<TrustTunnelPilotPanel onClose={vi.fn()} />);
    const button = await screen.findByRole('button', { name: /Скачать профиль TrustTunnel/ });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText(/Не удалось скачать профиль/)).toBeTruthy();
    expect(exportControls.download).not.toHaveBeenCalled();
  });
});
