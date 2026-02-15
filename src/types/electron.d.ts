export interface ElectronAPI {
  saveFlow: (data: string) => Promise<string | null>;
  loadFlow: () => Promise<string | null>;
  onThemeChanged: (callback: (theme: 'light' | 'dark') => void) => void;
  getSystemTheme: () => Promise<'light' | 'dark'>;
  onMenuCommand: (callback: (command: string) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
