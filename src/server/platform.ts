import { platform as osPlatform, release as osRelease } from 'node:os';

export const WINDOWS_11_MIN_BUILD = 22000;

export interface PlatformStatus {
  platform: string;
  release: string;
  build?: number;
  windows11: boolean;
  /** Present when the Toolkit is not running on Windows 11 (build 22000 or later). */
  warning?: string;
}

/** Detects Windows 11 from the OS release string, e.g. "10.0.22631". Pure when arguments are given. */
export function detectPlatform(
  platform: string = osPlatform(),
  release: string = osRelease(),
): PlatformStatus {
  const build = platform === 'win32' ? Number.parseInt(release.split('.')[2] ?? '', 10) : Number.NaN;
  const windows11 = platform === 'win32' && Number.isFinite(build) && build >= WINDOWS_11_MIN_BUILD;
  const status: PlatformStatus = {
    platform,
    release,
    windows11,
    ...(Number.isFinite(build) ? { build } : {}),
  };
  if (!windows11) {
    status.warning =
      'This Toolkit supports Windows 11 only. Results on this operating system are unsupported.';
  }
  return status;
}
