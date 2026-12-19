// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { App } from '../../src/ui/App.js';
import type { Inventory, Row, Status } from '../../src/ui/api.js';

const status: Status = {
  host: 'OLD',
  platform: 'win32',
  release: '10.0.22631',
  windows11: true,
  manifestLoaded: true,
  itemCount: 4,
  restoring: false,
};

function row(over: Partial<Row['item']> & { id: string }, extra: Partial<Row> = {}): Row {
  return {
    item: { kind: 'package', category: 'Packages', name: over.id, source: ['chocolatey'], details: {}, ...over },
    disposition: 'ReinstallFresh',
    proposal: { itemId: over.id, disposition: 'ReinstallFresh', rationale: `rationale for ${over.id}` },
    flags: [],
    ...extra,
  };
}

const rows: Row[] = [
  row(
    { id: 'choco:git', name: 'git', installedVersion: '2.40', availableVersion: '2.45' },
    {
      flags: ['newerVersion'],
      step: {
        id: 'step-git',
        itemId: 'choco:git',
        dependsOn: [],
        automated: true,
        requiresAdmin: true,
        command: 'choco install git --yes',
      },
    },
  ),
  row({ id: 'choco:node', name: 'nodejs' }),
  row(
    { id: 'wifi:home', name: 'HomeWifi', kind: 'wifi', category: 'Network', source: ['netsh'] },
    { disposition: 'Migrate' },
  ),
  row(
    { id: 'env:path', name: 'PATH', kind: 'env', category: 'DeveloperEnvironment', source: [] },
    { disposition: 'Manual', checklist: 'Re-create PATH by hand.' },
  ),
];

const inventory: Inventory = {
  items: rows,
  counts: {
    byDisposition: { Migrate: 1, ReinstallFresh: 2, Skip: 0, Manual: 1 },
    byCategory: {
      Packages: 2,
      Applications: 0,
      ApplicationSettings: 0,
      WindowsSettings: 0,
      Network: 1,
      Peripherals: 0,
      DeveloperEnvironment: 1,
      DataLocations: 0,
      Secrets: 0,
    },
  },
  collectorReport: [
    { id: 'chocolatey', status: 'ok', count: 2, durationMs: 10 },
    { id: 'wifi-profiles', status: 'failed', count: 0, durationMs: 5, error: 'netsh missing' },
    { id: 'scheduled-tasks', status: 'partial', count: 1, durationMs: 7, warning: 'Run elevated for all tasks' },
  ],
};

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const body = url === '/api/status' ? status : url === '/api/inventory' ? inventory : {};
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function violations(): Promise<string[]> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

async function openItems(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole('heading', { level: 3, name: 'Items per Disposition' });
  await user.click(screen.getByRole('button', { name: 'Items' }));
  await screen.findByRole('heading', { level: 3, name: 'Packages (2)' });
  return user;
}

describe('Dashboard overview (Requirements 9.2, 9.3, 9.7)', () => {
  it('shows counts per Disposition and Category and collector problems', async () => {
    render(<App />);
    const disp = await screen.findByRole('table', { name: 'Items per Disposition' });
    expect(within(disp).getByRole('row', { name: /Reinstall fresh\s*2/ })).toBeTruthy();
    const cat = screen.getByRole('table', { name: 'Items per Category' });
    expect(within(cat).getByRole('row', { name: /Network\s*1/ })).toBeTruthy();
    const alert = screen.getByText(/2 collector\(s\) did not finish cleanly/).closest('[role="alert"]');
    expect(alert?.textContent).toContain('netsh missing');
    expect(alert?.textContent).toContain('Run elevated for all tasks');
  });

  it('has no axe violations', async () => {
    render(<App />);
    await screen.findByRole('table', { name: 'Items per Disposition' });
    expect(await violations()).toEqual([]);
  });
});

describe('Items view (Requirements 9.2, 9.5)', () => {
  it('groups items by Category with name, Disposition, rationale and restore method', async () => {
    await openItems();
    const packages = screen.getByRole('region', { name: 'Packages (2)' });
    expect(within(packages).getByRole('button', { name: 'git' })).toBeTruthy();
    expect(within(packages).getByRole('button', { name: 'nodejs' })).toBeTruthy();
    expect(within(packages).getByText('rationale for choco:git')).toBeTruthy();
    expect(within(packages).getByText('choco install git --yes')).toBeTruthy();
    const network = screen.getByRole('region', { name: 'Network (1)' });
    expect(within(network).getByRole('button', { name: 'HomeWifi' })).toBeTruthy();
    expect(within(network).queryByRole('button', { name: 'git' })).toBeNull();
    expect(screen.queryByRole('region', { name: /Secrets/ })).toBeNull();
    expect(within(screen.getByRole('region', { name: /Developer environment/ })).getByText('Manual checklist')).toBeTruthy();
  });

  it('filters by Category, Disposition, Improvement flag and text', async () => {
    const user = await openItems();
    await user.selectOptions(screen.getByLabelText('Category'), 'Network');
    expect(screen.getByText(/Showing 1 of 4 items/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'git' })).toBeNull();
    await user.selectOptions(screen.getByLabelText('Category'), '');

    await user.selectOptions(screen.getByLabelText('Disposition'), 'Manual');
    expect(screen.getByText(/Showing 1 of 4 items/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'PATH' })).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Disposition'), '');

    await user.selectOptions(screen.getByLabelText('Improvement flag'), 'newerVersion');
    expect(screen.getByText(/Showing 1 of 4 items/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'git' })).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Improvement flag'), '');

    await user.type(screen.getByLabelText('Search'), 'wifi');
    expect(screen.getByText(/Showing 1 of 4 items/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'HomeWifi' })).toBeTruthy();
  });

  it('has no axe violations in the list or with the detail panel open', async () => {
    const user = await openItems();
    expect(await violations()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'git' }));
    await screen.findByRole('complementary', { name: 'git' });
    expect(await violations()).toEqual([]);
  });
});

describe('Detail panel (Requirements 9.4, 13.5)', () => {
  it('shows the exact restore command, flags and details, and moves focus into the panel', async () => {
    const user = await openItems();
    await user.click(screen.getByRole('button', { name: 'git' }));
    const panel = await screen.findByRole('complementary', { name: 'git' });
    await waitFor(() => expect(document.activeElement).toBe(panel));
    expect(within(panel).getByLabelText('Exact restore command').textContent).toBe('choco install git --yes');
    expect(within(panel).getByText(/installed 2\.40, available 2\.45/)).toBeTruthy();
    expect(within(panel).getByText(/Needs administrator rights/)).toBeTruthy();
    expect(within(panel).getByRole('radio', { name: 'Restore the latest version' })).toBeTruthy();
  });

  it('shows the manual checklist entry for an item with no automated step', async () => {
    const user = await openItems();
    await user.click(screen.getByRole('button', { name: 'PATH' }));
    const panel = await screen.findByRole('complementary', { name: 'PATH' });
    expect(within(panel).getByText('Re-create PATH by hand.')).toBeTruthy();
  });

  it('closes with the button', async () => {
    const user = await openItems();
    await user.click(screen.getByRole('button', { name: 'git' }));
    await screen.findByRole('complementary', { name: 'git' });
    await user.click(screen.getByRole('button', { name: 'Close details' }));
    expect(screen.queryByRole('complementary')).toBeNull();
  });
});

describe('Keyboard use and focus management (Requirement 9.8)', () => {
  it('switches views with Tab and Enter, and focuses the new view heading', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('table', { name: 'Items per Disposition' });

    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Skip to main content' }));

    const itemsTab = screen.getByRole('button', { name: 'Items' });
    itemsTab.focus();
    await user.keyboard('{Enter}');
    const heading = await screen.findByRole('heading', { level: 2, name: 'Items' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(itemsTab.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'Overview' }).getAttribute('aria-current')).toBeNull();

    // Tab order from the heading continues into the view's controls.
    await user.tab();
    expect(document.activeElement).toBe(screen.getByLabelText('Category'));
  });

  it('opens an item and selects one using only the keyboard', async () => {
    const user = await openItems();
    const gitButton = screen.getByRole('button', { name: 'git' });
    gitButton.focus();
    await user.keyboard('{Enter}');
    const panel = await screen.findByRole('complementary', { name: 'git' });
    await waitFor(() => expect(document.activeElement).toBe(panel));

    const box = screen.getByRole('checkbox', { name: 'Select nodejs' });
    box.focus();
    await user.keyboard(' ');
    expect((box as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/1 selected/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Apply to 1 item(s)' })).toHaveProperty('disabled', false);
  });
});

describe('Verify re-run (Requirement 11.6)', () => {
  it('re-runs only the missing items through the restore route', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (init?.body) calls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        const body =
          url === '/api/status'
            ? status
            : url === '/api/inventory'
              ? inventory
              : url === '/api/verify'
                ? {
                    entries: [
                      { itemId: 'choco:git', name: 'git', disposition: 'ReinstallFresh', status: 'missing' },
                      { itemId: 'choco:node', name: 'nodejs', disposition: 'ReinstallFresh', status: 'present' },
                    ],
                    manual: [],
                    complete: false,
                  }
                : url === '/api/restore'
                  ? { dryRun: false, state: { steps: {}, log: [] }, paused: false }
                  : {};
        return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
      }),
    );
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { level: 3, name: 'Items per Disposition' });
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    await user.click(await screen.findByRole('button', { name: 'Run verification' }));
    const rerun = await screen.findByRole('button', { name: 'Re-run only the missing items' });
    await user.click(rerun);
    await waitFor(() => expect(calls.some((c) => c.url === '/api/restore')).toBe(true));
    const restore = calls.find((c) => c.url === '/api/restore');
    expect(restore?.body['onlyItemIds']).toEqual(['choco:git']);
    expect(restore?.body['dryRun']).toBe(false);
  });
});

describe('Settings discovery view (Requirement 5.3 to 5.5)', () => {
  it('labels candidates as unverified and confirms one', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (init?.body) calls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        const body = url === '/api/status' ? status
          : url === '/api/inventory' ? inventory
          : url === '/api/settings/apps' ? { apps: [{ itemId: 'app2', name: 'Acme Tool', installDate: '2020-01-01' }] }
          : url.startsWith('/api/settings/candidates')
            ? {
                app: 'Acme Tool',
                installDate: '2020-01-01',
                verified: false,
                candidates: [
                  { path: '%LOCALAPPDATA%\\Acme', modified: '2024-05-01T00:00:00.000Z', verified: false },
                  { path: '%LOCALAPPDATA%\\Other', modified: '2024-05-01T00:00:00.000Z', verified: false },
                ],
              }
            : url === '/api/settings/confirm' ? { added: [{ id: 'x', name: 'Acme Tool settings' }], catalogFile: 'catalog.user/settings.user.yaml' }
            : {};
        return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
      }),
    );
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { level: 3, name: 'Items per Disposition' });
    await user.click(screen.getByRole('button', { name: 'Settings discovery' }));
    await user.click(await screen.findByRole('button', { name: 'Acme Tool' }));
    const table = await screen.findByRole('table', { name: 'Unverified candidate settings locations' });
    // The filter starts with the app's first word, so only the matching folder is listed.
    expect(within(table).getAllByText('Unverified candidate')).toHaveLength(1);
    expect(await violations()).toEqual([]);
    await user.click(within(table).getByRole('checkbox', { name: 'Safe to copy' }));
    await user.click(within(table).getByRole('button', { name: /Confirm %LOCALAPPDATA%\\Acme for Acme Tool/ }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/settings/confirm')).toBe(true));
    expect(calls.find((c) => c.url === '/api/settings/confirm')?.body).toEqual({
      itemId: 'app2',
      path: '%LOCALAPPDATA%\\Acme',
      safeToCopy: true,
    });
  });
});
