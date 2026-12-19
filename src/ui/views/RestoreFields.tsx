import type { RestoreOptions } from '../api.js';

interface Props {
  options: RestoreOptions;
  onChange: (next: RestoreOptions) => void;
}

/** Payload folder, Secret Bundle and passphrase inputs, shared by the Plan and Verify views. */
export function RestoreFields({ options, onChange }: Props): JSX.Element {
  const set = (patch: Partial<RestoreOptions>): void => onChange({ ...options, ...patch });
  return (
    <fieldset>
      <legend>Files for the restore</legend>
      <p>
        Point these at the payload folder and Secret Bundle you exported from the old laptop. The bundle is opened only
        for a real run, and the decrypted copy is deleted afterwards.
      </p>
      <label>
        Payload folder (absolute path)
        <input value={options.payloadPath} onChange={(e) => set({ payloadPath: e.target.value })} placeholder="E:\migration\payload" />
      </label>
      <label>
        Secret Bundle file (absolute path)
        <input value={options.bundlePath} onChange={(e) => set({ bundlePath: e.target.value })} placeholder="E:\migration\secrets.lmtsb" />
      </label>
      <label>
        Secret Bundle passphrase
        <input type="password" autoComplete="off" value={options.passphrase} onChange={(e) => set({ passphrase: e.target.value })} />
      </label>
    </fieldset>
  );
}
