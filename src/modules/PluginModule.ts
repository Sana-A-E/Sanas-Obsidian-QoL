import { App } from 'obsidian';
import SanasObsidianQolPlugin from '../main';

/**
 * Interface for a plugin module that can be toggled on and off.
 */
export interface PluginModule {
	id: string;
	name: string;
	description: string;

	/**
	 * Called when the module is enabled (or at startup if already enabled).
	 */
	load(app: App, plugin: SanasObsidianQolPlugin): void | Promise<void>;

	/**
	 * Called when the module is disabled (or at plugin unload).
	 */
	unload(app: App, plugin: SanasObsidianQolPlugin): void | Promise<void>;
}
