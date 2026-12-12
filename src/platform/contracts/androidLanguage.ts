export interface AndroidLanguagePort {
    // Comma-separated BCP 47 tags. Android 7–12 have no per-app setting.
    // On Android 13+, an empty appLocales means the user chose System.
    read(): Promise<{ systemLocales: string; appLocales?: string }>;
    write(tag: string): Promise<void>;
    listen(refresh: () => void): void;
}
