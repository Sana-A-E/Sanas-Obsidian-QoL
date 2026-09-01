# File/Folder Hider

The **File/Folder Hider** is a core quality-of-life module in **Sana's QoL**. It allows you to selectively hide files and folders from Obsidian's UI so you can declutter your workspace and focus on what matters.

When a folder is hidden, all files and subfolders inside it are automatically hidden as well.

---

## Features & Highlights

- **Multiple Matching Modes**: Hide items using **Exact**, **Substring**, **Wildcard**, or **Regex** patterns.
- **Flexible Target Locations**: Choose exactly where to hide items—Native Files Explorer, Native Search Results, or Make.md Navigator.
- **One-Click Context Menu Hiding**: Right-click any file or folder in the file tree and click **Hide** to instantly hide it.
- **Automatic Path Tracking**: If you move or rename a hidden file or folder, exact and substring rules update automatically to match its new path.

---

## Getting Started

1. Open Obsidian **Settings** and navigate to **Sana's QoL**.
2. Enable the **File/Folder Hider** toggle under the **Modules** section.
3. Once enabled, the File/Folder Hider settings section will appear below.

![File Hider Settings Overview](images/file-hider-settings.png)

---

## Pattern Matching Modes

When adding or editing a pattern, you can choose from four matching modes:

| Mode | How it Works | Example |
| :--- | :--- | :--- |
| **Exact** | Matches the exact name or path. | `secret-note.md` |
| **Substring** | Matches if the text appears anywhere in the name or path. | `draft` |
| **Wildcard** | Uses `*` (any characters) and `?` (single character). | `*.tmp` or `z_*` |
| **Regex** | Advanced regular expression matching. | `^202[0-9]-.*\.md$` |

### 💡 Matching Rules & Slashes (`/`)

- **Without a slash (`/`)**: The pattern is checked against the **filename** only. For example, a wildcard pattern of `z_*` will hide `z_note.md` no matter which folder it is in.
- **With a slash (`/`)**: The pattern is checked against the **full file path** from the root of your vault. For example, `Templates/z_*` will only hide files starting with `z_` inside the `Templates` folder.

![Editing Patterns](images/pattern-editor.png)

---

## Managing Patterns

- **Add a Pattern**: Click the **Add pattern** button, select the mode, and type your pattern.
- **Edit a Pattern**: Click the **Pencil (Edit)** icon on any pattern row to edit the text inline. Click the **Checkmark (Confirm)** icon or press `Enter` to save your changes.
- **Delete a Pattern**: Click the **Trash** icon to remove a pattern.

---

## Target Locations (Hide from:)

You can toggle file hiding independently across different parts of Obsidian:

- **Files**: Hides matching items from Obsidian's native File Explorer.
- **Search**: Hides matching items from native search results.
- **Navigator (Make.md)**: Hides matching items from the Make.md plugin's Navigator tree view (if Make.md is installed and active).

![Hide From Targets](images/hide-from-targets.png)

---

## Context Menu Shortcut

You don't need to manually type paths into settings!

1. Right-click any file or folder in Obsidian's File Explorer (or Make.md Navigator).
2. Select **Hide** (with the closed-eye icon).
3. The item will immediately be hidden, and an **Exact** pattern will automatically be saved in your settings.

![Right-click Context Menu Hide](images/context-menu-hide.png)
