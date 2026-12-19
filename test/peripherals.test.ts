import { describe, expect, it } from 'vitest';
import {
  annotatePeripheralItem,
  classifyPeripheral,
  loadPeripheralCatalog,
  peripheralItems,
} from '../src/core/peripherals.js';
import type { Peripheral } from '../src/core/types.js';

const catalog = loadPeripheralCatalog('catalog/peripherals.yaml');
const dev = (over: Partial<Peripheral>): Peripheral => ({
  id: 'd1',
  name: 'Device',
  bus: 'usb',
  instanceId: 'USB\\x',
  ...over,
});

describe('classifyPeripheral', () => {
  it('marks built-in hardware internal', () => {
    expect(classifyPeripheral(dev({ name: 'Integrated Camera' }), catalog.internalDevices)).toBe('internal');
    expect(classifyPeripheral(dev({ vendorId: '8087', productId: '0033' }), catalog.internalDevices)).toBe('internal');
    expect(classifyPeripheral(dev({ name: 'HID-compliant touchpad' }), catalog.internalDevices)).toBe('internal');
  });
  it('marks everything else personal', () => {
    expect(classifyPeripheral(dev({ vendorId: '256f' }), catalog.internalDevices)).toBe('personal');
    expect(classifyPeripheral(dev({}), [])).toBe('personal');
  });
});

describe('peripheralItems', () => {
  it('creates software and settings items for a SpaceMouse', () => {
    const items = peripheralItems(dev({ name: 'SpaceMouse', vendorId: '256F', productId: 'c635' }), catalog);
    const sw = items.find((i) => i.kind === 'package');
    expect(sw?.name).toBe('3Dconnexion 3DxWare');
    expect(sw?.details['packageId']).toBeUndefined();
    expect(sw?.details['url']).toContain('3dconnexion.com');
    const st = items.find((i) => i.kind === 'settings');
    expect(st?.dependsOn).toEqual([sw?.id]);
  });
  it('matches Logitech and Kensington vendors', () => {
    expect(peripheralItems(dev({ vendorId: '046d' }), catalog).length).toBeGreaterThan(0);
    expect(peripheralItems(dev({ vendorId: '047d' }), catalog).length).toBeGreaterThan(0);
  });
  it('returns nothing for unknown devices and internal devices', () => {
    expect(peripheralItems(dev({ vendorId: 'ffff' }), catalog)).toEqual([]);
    expect(peripheralItems(dev({ name: 'Integrated Camera', vendorId: '046d' }), catalog)).toEqual([]);
  });
  it('stores annotations as plain data', () => {
    const item = { id: 'x', kind: 'peripheral', category: 'Peripherals' as const, name: 'n', source: [], details: {} };
    const out = annotatePeripheralItem(item, { note: 'n', url: 'https://example.com', disposition: 'Manual' });
    expect(out.details['annotation']).toEqual({ note: 'n', url: 'https://example.com', disposition: 'Manual' });
  });
});
