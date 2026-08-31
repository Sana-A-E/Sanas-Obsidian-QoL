import { App } from 'obsidian';
import SanasObsidianQolPlugin from '../main';
import { PluginModule } from './PluginModule';

export class ModuleRegistry {
	private modules: Map<string, PluginModule> = new Map();
	private loadedModules: Set<string> = new Set();
	private plugin: SanasObsidianQolPlugin;
	private app: App;

	constructor(app: App, plugin: SanasObsidianQolPlugin) {
		this.app = app;
		this.plugin = plugin;
	}

	registerModule(module: PluginModule) {
		this.modules.set(module.id, module);
	}

	getModules(): PluginModule[] {
		return Array.from(this.modules.values());
	}

	getModule(id: string): PluginModule | undefined {
		return this.modules.get(id);
	}

	async loadModules() {
		for (const module of this.modules.values()) {
			// Check if module is enabled in settings
			const isEnabled = (this.plugin.settings as any)[`module_${module.id}_enabled`];
			if (isEnabled) {
				await this.enableModule(module.id);
			}
		}
	}

	async unloadAll() {
		for (const id of this.loadedModules) {
			await this.disableModule(id);
		}
	}

	async enableModule(id: string) {
		if (this.loadedModules.has(id)) return;
		const module = this.modules.get(id);
		if (module) {
			await module.load(this.app, this.plugin);
			this.loadedModules.add(id);
		}
	}

	async disableModule(id: string) {
		if (!this.loadedModules.has(id)) return;
		const module = this.modules.get(id);
		if (module) {
			await module.unload(this.app, this.plugin);
			this.loadedModules.delete(id);
		}
	}

	isModuleLoaded(id: string): boolean {
		return this.loadedModules.has(id);
	}
}
