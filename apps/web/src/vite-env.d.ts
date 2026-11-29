/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** Show the demo-accounts panel on the login screen (default: shown). Set to "false" in production. */
  readonly VITE_DEMO_MODE?: string;
  readonly VITE_MAP_TILE_URL?: string;
}
