export function vaultLayout(mille: string, windows?: boolean): Record<string, string[]>;
export function releaseVaultInspector(): {
  member(name: string, bytes: Buffer): void;
  supported(): boolean;
};
